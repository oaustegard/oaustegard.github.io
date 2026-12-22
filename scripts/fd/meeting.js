/* ============================================================
   scripts/fd/meeting.js

   Pairing with one link. The link holds a secret. Every page that opens
   it goes to the same room of the lobby (workers/rally-lobby, a small
   relay on Cloudflare), and the pages exchange their connection details
   there, encrypted with that secret. Files never pass through the lobby.

   The pages stay in the room, so they find each other again by
   themselves after a phone was suspended or a page was reloaded.

   DOM-free: Signaling makes the connection, app.js shows what happens.
   See "Pairing" in scripts/fd/PROTOCOL.md.
   ============================================================ */

const LOBBY         = 'wss://rally-lobby.austegard.workers.dev/room/';
const OPEN_WAIT     = 5000;     /* ms: longest wait for the lobby to answer */
const PING_EVERY    = 25000;    /* ms between checks of the lobby connection */
const PONG_WAIT     = 4000;     /* ms: no answer for this long = that connection is gone */
const ANSWER_WAIT   = 3000;     /* ms: nobody spoke up for this long = nobody is there */
const ATTEMPT       = 12000;    /* ms: a direct connection that is not up after this long is tried again */
const ASK_AGAIN     = 60000;    /* ms between questions while the other page is taken. It also calls when it is free */
const LONGEST_PAUSE = 30000;    /* ms: the pauses between attempts and between lobby connections grow up to this */
const HOLD          = 120000;   /* ms: after a loss in the middle of a transfer, the place stays free for the same device */
const NO_OFFER_WAIT = 6000;     /* ms: an answer that brings no offer within this time may have been lost */
const SAME_DEVICE_WAIT = 1500;  /* ms: another tab of the same browser waits this long for someone else to turn up */

const bytesOf = (text) => new TextEncoder().encode(text);
const base64 = (bytes) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''));
const unbase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** 128 random bits for a new link, as 22 characters. */
export function newSecret() {
  return base64(crypto.getRandomValues(new Uint8Array(16))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The secret in a pasted link, or null. */
export function parseMeeting(text) {
  const m = String(text || '').match(/#r=([\w-]{22})(?![\w-])/);
  return m ? m[1] : null;
}

/** The lobby sees the room's name. The secret, and so the key, cannot be worked out from it. */
export async function roomAndKey(secret) {
  const digest = async (what) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytesOf('filedrop ' + what + ' ' + secret)));
  const name = Array.from((await digest('room')).slice(0, 8), (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[b % 32]).join('');
  return { room: name, key: await crypto.subtle.importKey('raw', await digest('key'), 'AES-GCM', false, ['encrypt', 'decrypt']) };
}

/**
 * Meeting: finds the other page and keeps the two connected.
 *
 * Every page says 'here' when it enters the room, when its direct connection is lost, and when an
 * attempt fails. Whoever hears it answers. Of two pages, the one with the higher lobby id makes the
 * offer, so it does not matter who made the link: the sender may well open it too, to get back to the page.
 *
 * Events (via .on(event, cb)), for the text on the page while there is no direct connection:
 *   'alone'     nobody else is in the room
 *   'pairing'   the other page is there; connecting
 *   'blocked'   the other page is there, but attempts at a direct connection fail. Trying goes on.
 *   'busy'      the other page is connected to someone else. Asking goes on.
 *   'offline'   the lobby cannot be reached. Trying goes on.
 */
export class Meeting {
  constructor(signaling, opts = {}) {
    this.signaling = signaling;
    this.who = opts.who || newSecret();            /* this page, also after a reload */
    this.device = opts.device || this.who;         /* this browser */
    this.transferring = opts.transferring || (() => false);
    this.lobby = opts.lobby || LOBBY;
    this.newSocket = opts.newSocket || ((url) => new WebSocket(url));

    this.secret = null;
    this.ws = null;
    this.id = null;            /* what the lobby calls this page. New with every lobby connection */
    this.partner = null;       /* { id, who, device } of the page this one is connected or connecting to */
    this.attempt = null;       /* { n, heard } of the connection being made. heard: the other page has taken part in it */
    this.failures = 0;
    this.lostAt = 0;
    this.drops = 0;            /* lobby connections lost in a row */
    this.timers = {};
    this._listeners = {};
    this._line = Promise.resolve();   /* encryption is asynchronous: messages keep their order */

    signaling.on('statechange', ({ kind }) => {
      if (!this.secret) return;
      if (kind === 'connected') this._settled();
      if (kind === 'dead') this.lostAt = Date.now();
      if (kind === 'dead' && !this._replacing) { this._endAttempt(); this._say(); }
    });
  }

  on(event, cb) {
    (this._listeners[event] || (this._listeners[event] = [])).push(cb);
    return this;
  }
  _emit(event) {
    if (this.signaling.isUp) return;
    console.log('[meeting]', event);
    for (const cb of this._listeners[event] || []) cb();
  }

  _after(name, ms, fn) {
    clearTimeout(this.timers[name]);
    this.timers[name] = setTimeout(fn, ms);
  }

  /* ---------- the lobby connection ---------- */

  /** Enter the room of this secret. Resolves to whether the lobby answered; if it did not, trying goes on. */
  async join(secret) {
    this.leave();
    this.secret = secret;
    const { room, key } = await roomAndKey(secret);
    if (this.secret !== secret) return false;
    this.key = key;
    this.url = this.lobby + room + '?name=fd';
    return new Promise((resolve) => { this._entered = resolve; this._connect(); });
  }

  leave() {
    const { ws } = this;
    this.secret = this.ws = this.id = this.partner = this.attempt = null;
    this.failures = this.drops = 0;
    for (const name in this.timers) clearTimeout(this.timers[name]);
    if (ws) ws.close();
  }

  _connect() {
    clearTimeout(this.timers.connect);
    if (this.ws) { const old = this.ws; this.ws = null; old.close(); }
    this.id = null;
    const ws = this.ws = this.newSocket(this.url);
    let full = false;
    const lost = (why) => {
      if (this.ws !== ws) return;
      console.log('[meeting] lobby connection lost:', why);
      this.ws = this.id = null;
      ws.close();
      this._enteredAs(false);
      if (!this.secret) return;
      if (full) { this._after('connect', LONGEST_PAUSE, () => this._connect()); return; }
      this.drops++;
      if (this.drops > 1) this._emit('offline');       /* one loss is normal after a pause */
      this._after('connect', Math.min(LONGEST_PAUSE, 250 * 2 ** this.drops), () => this._connect());
    };
    this._lost = lost;
    this._after('pong', OPEN_WAIT, () => lost('no answer'));
    ws.onmessage = ({ data }) => { if (this.ws !== ws) return; if (data.startsWith('{"t":"full"')) full = true; this._read(data); };
    ws.onclose = () => lost('closed');
    ws.onerror = () => lost('error');
  }

  _enteredAs(ok) {
    if (this._entered) this._entered(ok);
    this._entered = null;
  }

  /** Is the lobby still there? A suspended page keeps a socket that looks open. */
  _ping() {
    if (!this.ws || !this.id) return;
    this._after('pong', PONG_WAIT, () => this._lost('no pong'));
    try { this.ws.send('{"t":"ping"}'); } catch (e) { this._lost(e.message); }
  }

  /** The page is on screen again after `away` ms: check both connections now. */
  async wake(away) {
    if (!this.secret) return;
    if (this.signaling.isUp) {
      this._ping();
      /* on a slow link the answer waits behind the data that is on its way */
      if (await this.signaling.probe(this.transferring() ? 6000 : 3000) || !this.secret) return;
      this.signaling.declareDead();
      away = Infinity;
    }
    if (this.attempt) { this._ping(); return; }
    /* a phone cuts the lobby connection too, and asking takes longer than making a new one */
    if (!this.id || away > 3000) { this.drops = 0; this._connect(); } else this._say();
  }

  _read(data) {
    let msg;
    try { msg = JSON.parse(data); } catch (e) { return; }
    clearTimeout(this.timers.pong);
    this._after('ping', PING_EVERY, () => this._ping());
    if (msg.t === 'hello') {
      this.id = msg.id;
      this.drops = 0;
      this._enteredAs(true);
      if (this.signaling.isUp || msg.peers.length) this._say(); else this._emit('alone');
    } else if (msg.t === 'full') {
      this._enteredAs(true);
      this._emit('busy');
    } else if (msg.t === 'leave') {
      if (this.partner && this.partner.id === msg.id && !this.signaling.isUp) {
        this._endAttempt();
        this.failures = 0;
        this.partner = { ...this.partner, id: null };
        this._say();
      }
    } else if (msg.t === 'fd') {
      const { secret } = this;
      this._line = this._line.then(async () => {
        const inside = await this._decrypt(msg.x);
        if (inside && this.secret === secret) await this._handle(inside, msg.from);
      }).catch((e) => console.log('[meeting]', e.message));
    }
  }

  async _decrypt(x) {
    try {
      const bytes = unbase64(x);
      return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, this.key, bytes.slice(12))));
    } catch (e) { return null; }       /* not from someone with the link */
  }

  _send(msg, to) {
    const { ws, key } = this;
    this._out = (this._out || Promise.resolve()).then(async () => {
      if (!ws || this.ws !== ws || !this.id) return;     /* every page says 'here' again on its next connection */
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytesOf(JSON.stringify(msg))));
      const all = new Uint8Array(12 + sealed.length);
      all.set(iv);
      all.set(sealed, 12);
      if (this.ws === ws) ws.send(JSON.stringify({ t: 'fd', to, x: base64(all) }));
    }).catch((e) => console.log('[meeting] not sent:', e.message));
  }

  /* ---------- finding the other page ---------- */

  /** Who this page is. `keeps`: the device it still has files for, and holds the place for. */
  _me() {
    const keeps = this.partner && !this.signaling.isUp && this.transferring() ? this.partner.device : null;
    return { who: this.who, device: this.device, keeps };
  }

  /** Say 'here' to one page, or to the whole room and see whether anyone answers. */
  _say(to) {
    const { isUp } = this.signaling;
    this._send({ k: 'here', ...this._me(), up: isUp && this.partner ? this.partner.who : null }, to);
    if (isUp) return;
    if (to) this._after('again', NO_OFFER_WAIT, () => { if (!this.signaling.isUp && !this.attempt) this._say(); });
    else this._after('answer', ANSWER_WAIT, () => { if (!this.attempt) this._emit('alone'); });
  }

  async _handle(msg, from) {
    const page = { id: from, who: msg.who, device: msg.device, waits: msg.keeps === this.device };
    if (msg.k === 'here') { this._onHere(page, msg.up); return; }
    if (msg.k === 'busy') {
      if (this.signaling.isUp || (this.attempt && this.partner.id !== from)) return;
      this._endAttempt();
      this._emit('busy');
      this._after('again', ASK_AGAIN, () => this._say());
      return;
    }
    if (msg.k === 'offer') {
      if (!this._free(page)) { this._send({ k: 'busy' }, from); return; }
      this._begin(page, msg.n);
      this.attempt.heard = true;
      await this.signaling.takeOffer(msg.sdp, this._sender(msg.n, from));
      return;
    }
    if (!this.attempt || msg.n !== this.attempt.n) return;       /* belongs to an attempt that was replaced */
    if (msg.k === 'answer') { this.attempt.heard = true; await this.signaling.takeAnswer(msg.sdp); }
    if (msg.k === 'addr') this.signaling.takeAddress(msg.c);
  }

  /** May this page be the partner? Yes, unless another one is. Someone else is preferred to a tab of this browser. */
  _free(page) {
    const { partner } = this;
    if (!partner || partner.who === page.who) return true;
    if (page.waits && !this.transferring()) return true;      /* it has the rest of a transfer for this device */
    if (this.signaling.isUp || this.attempt) return partner.device === this.device && page.device !== this.device && !this.transferring();
    /* lost in the middle of a transfer: that device is probably on its way back */
    return page.device === partner.device || !this.transferring() || Date.now() - this.lostAt > HOLD;
  }

  _onHere(page, up) {
    clearTimeout(this.timers.answer);
    if (!this._free(page)) { this._send({ k: 'busy' }, page.id); return; }
    if (this.partner && this.partner.who === page.who) {
      if (this.signaling.isUp && up === this.who) { this.partner.id = page.id; return; }    /* only its lobby connection is new */
      /* being connected right now, unless it was part of that already: then it has given up on it */
      if (this.attempt && this.partner.id === page.id && !this.attempt.heard) return;
    }
    if (page.device === this.device && !this.signaling.isUp) {
      this._after('sameDevice', SAME_DEVICE_WAIT, () => { if (!this.signaling.isUp && !this.attempt) this._pair(page); });
      return;
    }
    this._pair(page);
  }

  _pair(page) {
    if (!this.id) return;
    if (this.id < page.id) { this._say(page.id); return; }       /* the other page makes the offer */
    const n = newSecret();
    this._begin(page, n);
    const send = this._sender(n, page.id);
    this.signaling.startOffer((m) => send(m.k === 'offer' ? { ...m, ...this._me() } : m))
      .catch((e) => console.log('[meeting] no offer:', e.message));
  }

  /* ---------- one attempt at a direct connection ---------- */

  /** Making an offer takes a while. What belongs to an attempt that has been replaced by then is not sent. */
  _sender(n, to) {
    return (m) => { if (this.signaling.isUp || (this.attempt && this.attempt.n === n)) this._send({ ...m, n }, to); };
  }

  _begin(page, n) {
    this._endAttempt();
    if (this.signaling.isUp) {           /* the other page noticed first that the connection is gone */
      this._replacing = true;
      this.signaling.declareDead();
      this._replacing = false;
    }
    if (this.partner && this.partner.who !== page.who) this.failures = 0;
    this.partner = page;
    this.attempt = { n };
    this._emit(this.failures > 1 ? 'blocked' : 'pairing');
    this._after('attempt', ATTEMPT, () => {
      this.attempt = null;
      this.failures++;
      if (this.failures > 1) this._emit('blocked');
      this._after('again', Math.min(LONGEST_PAUSE, 500 * 2 ** this.failures), () => this._say());
    });
  }

  _endAttempt() {
    this.attempt = null;
    for (const name of ['attempt', 'again', 'answer', 'sameDevice']) clearTimeout(this.timers[name]);
  }

  _settled() {
    this._endAttempt();
    this.failures = 0;
  }
}
