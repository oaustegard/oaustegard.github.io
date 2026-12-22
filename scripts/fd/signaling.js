/* ============================================================
   scripts/fd/signaling.js

   WebRTC connection lifecycle, and two ways to set a connection up:
   descriptions that meeting.js passes on at once through the lobby, or
   codes that people carry: one out (the invite), one back (the reply).

   DOM-free: depends only on sdp-codec.js and browser globals
   (RTCPeerConnection, location). app.js wires its events to the page
   and passes the open RTCDataChannel to transfer.js.

   See scripts/fd/PROTOCOL.md for the module boundaries.
   ============================================================ */

import { encodeBlob, decodeBlob } from './sdp-codec.js?v=5';

const GATHER_CAP       = 3000;    /* ms: longest wait for network addresses before a code is made */
const GATHER_SETTLE    = 250;     /* ms: no new address for this long after a public one = good enough */
const CHANNEL_LABEL    = 'filedrop-manual';
const DISCONNECT_GRACE = 5000;    /* ms: 'disconnected' often self-heals; wait before declaring dead */
const RESTART_DEADLINE = 12000;   /* ms: an ICE restart must land within this window */
const REPLY_PATIENCE   = 15 * 60 * 1000;  /* ms: how long the replying side keeps trying to connect */
const INVITE_PATIENCE  = 3 * 60 * 1000;   /* ms: the same for the inviting side, once it has the reply */
const RETRY_CHECK      = 2000;    /* ms between looks at a connection that is not up yet */

/* Two STUN operators, so one of them being blocked or down costs nothing. They only tell the
   browser its own public address. No TURN relay: the data always goes directly. */
function defaultIceServers() {
  if (typeof location !== 'undefined' && location.hash.includes('nostun')) return [];
  return [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
}

/* Base page URL with a fresh cache-busting query param. The payload stays
   in the #fragment (never sent to any server); ?b= only makes each session's
   URL unique so the recipient always fetches the current page instead of a
   stale cached one - which matters, since an old cached decoder may not
   read codes produced by a newer encoder. */
function defaultPageUrl() {
  /* GitHub Pages serves /fd for fd.html, so generated links use the short form */
  return location.origin + location.pathname.replace(/\.html$/, '') + '?b=' + Date.now().toString(36);
}

/* ---------- codes and links ---------- */

/** A short tag for an invite. The reply link carries it, so a tab can tell whose reply it is. */
export function inviteTag(code) {
  let h = 0x811c9dc5;                    /* FNV-1a, 32 bits */
  for (let i = 0; i < code.length; i++) h = Math.imul(h ^ code.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/**
 * Find a code in whatever was pasted: a link, a link inside a message, or the bare code.
 * Returns { code, kind: 'invite' | 'reply' | null, tag } or null when there is none.
 */
export function parseCode(text) {
  const s = String(text || '').trim();
  const link = s.match(/#([oa])=([\w-]+)(?:&i=(\w+))?/);
  if (link) return { code: link[2], kind: link[1] === 'o' ? 'invite' : 'reply', tag: link[3] || null };
  const bare = s.replace(/\s+/g, '');
  return /^[012][\w-]{40,}$/.test(bare) ? { code: bare, kind: null, tag: null } : null;
}

/** The contents of a code. Throws with a message for the person when it is damaged. */
export async function readCode(parsed) {
  try { return await decodeBlob(parsed.code); } catch (e) {
    console.warn('[codec] cannot read the code:', e.message);
    throw new Error('that code is damaged or cut short. Copy the whole link and try again.');
  }
}

/** 'invite' or 'reply'. A bare code does not say, so look inside. */
export async function codeKind(parsed) {
  return parsed.kind || ((await readCode(parsed)).t === 'o' ? 'invite' : 'reply');
}

/* ---------- gathering network addresses ----------
   The code has to carry the addresses (ICE candidates), so it cannot be made before they are known.
   Browsers report 'complete' only when every network interface and STUN server has answered or timed
   out, which takes seconds on a machine with a VPN or a blocked STUN server. The useful addresses are
   there long before that, so stop when a public one has arrived and nothing new follows it.
   Resolves to 'complete', 'enough' or 'timeout'. */
export function gatherEnough(pc, { cap = GATHER_CAP, settle = GATHER_SETTLE, wantPublic = true } = {}) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve('complete');
  return new Promise((resolve) => {
    let quiet = null;
    let useful = false;
    const capTimer = setTimeout(() => finish('timeout'), cap);
    const seen = (text) => {
      if (/ typ srflx/.test(text) || (!wantPublic && / typ host/.test(text))) useful = true;
      if (!useful) return;
      clearTimeout(quiet);
      quiet = setTimeout(() => finish('enough'), settle);
    };
    const onCandidate = (ev) => { if (ev.candidate && ev.candidate.candidate) seen(ev.candidate.candidate); };
    const onState = () => { if (pc.iceGatheringState === 'complete') finish('complete'); };
    function finish(how) {
      clearTimeout(capTimer);
      clearTimeout(quiet);
      pc.removeEventListener('icecandidate', onCandidate);
      pc.removeEventListener('icegatheringstatechange', onState);
      resolve(how);
    }
    pc.addEventListener('icecandidate', onCandidate);
    pc.addEventListener('icegatheringstatechange', onState);
    seen((pc.localDescription && pc.localDescription.sdp) || '');
  });
}

/** How many candidates a local description ended up carrying. */
export function countCandidates(sdp) {
  return (String(sdp || '').match(/^a=candidate:/gm) || []).length;
}

/** Give each candidate a new foundation: browsers ignore an exact copy of one they already know. */
export function freshCandidates(sdp, round) {
  return (String(sdp || '').match(/^a=candidate:.*$/gm) || [])
    .map((line, i) => line.trim().slice(2).replace(/^candidate:\S+/, 'candidate:' + (round * 100 + i + 1)));
}

/**
 * Signaling: one WebRTC connection at a time, paired by codes that people carry. No DOM.
 *
 * Events (via .on(event, cb)):
 *   'channelopen'   (RTCDataChannel) - the data channel is open; hand it to transfer.js
 *   'channelclose'  () - the data channel closed
 *   'statechange'   ({kind}) - connection lifecycle, for status text:
 *       'connecting'    the inviting side has the reply and is trying
 *       'retrying'      not up yet after a full round of attempts; trying again
 *       'failed'        never came up; no more attempts
 *       'connected' | 'disconnected' | 'reconnecting' | 'dead'   after it was up
 */
export class Signaling {
  constructor(opts = {}) {
    this.iceServers   = opts.iceServers   || defaultIceServers();
    this.channelLabel = opts.channelLabel || CHANNEL_LABEL;
    this.gather       = { wantPublic: this.iceServers.length > 0, ...opts.gather };
    this.pageUrl      = opts.pageUrl      || defaultPageUrl;

    this.pc = null;
    this.dc = null;

    /* ---------- connection liveness / reconnect state ---------- */
    this.inviteTag     = null;    /* tag of the invite this side is waiting on */
    this.isInviter     = false;   /* which side initiated the CURRENT pairing */
    this.wasConnected  = false;   /* dc has opened at least once this pairing */
    this.reconnPending = false;   /* a "connection dead" notice is outstanding */
    this.deadTimer     = null;    /* pending declare-dead fallback */
    this._applying     = null;    /* the pc whose reply is being applied */
    this._retry        = null;    /* { pc, until, round, timer } while a first connection is attempted */
    this._early        = [];      /* addresses that arrived before the description they belong to */
    this._heard        = new Set();   /* probes waiting for any sign of life on the data channel */

    this._listeners = {};
  }

  on(event, cb) {
    (this._listeners[event] || (this._listeners[event] = [])).push(cb);
    return this;
  }

  _emit(event, ...args) {
    const cbs = this._listeners[event];
    if (!cbs) return;
    for (const cb of cbs) {
      try { cb(...args); } catch (e) { console.error('[signaling] listener error:', e); }
    }
  }

  /** True while the data channel is open and nothing says that the connection is gone. */
  get isUp() {
    return !!(this.wasConnected && !this.reconnPending && this.dc && this.dc.readyState === 'open');
  }

  /** The largest message the other browser takes, up to the 256 KB that every browser handles. */
  get maxMessageSize() {
    return Math.min(262144, (this.pc && this.pc.sctp && this.pc.sctp.maxMessageSize) || 262144);
  }

  /** True while an invite is out and its reply has not been applied. */
  get awaitingReply() {
    return !!(this.pc && this.isInviter && this.pc.signalingState === 'have-local-offer');
  }

  /* ---------- peer connection ---------- */

  _newPC() {
    const p = new RTCPeerConnection({ iceServers: this.iceServers });
    p.oniceconnectionstatechange = () => {
      if (this._stale(p)) return;
      const state = p.iceConnectionState;
      console.log('[ice] state:', state);
      if (!this.wasConnected) {
        if (state === 'disconnected' || state === 'failed') this._tryAgain();
        return;
      }
      if (state === 'failed') { this.tryIceRestart(); return; }
      if (state === 'connected' || state === 'completed') {
        this._cancelDeadTimer();
        this._emit('statechange', { kind: 'connected' });
      }
      if (state === 'disconnected') {
        this._emit('statechange', { kind: 'disconnected' });
        /* often self-heals within seconds; declare dead only if it persists */
        if (!this.deadTimer) this.deadTimer = setTimeout(() => {
          this.deadTimer = null;
          if (this.pc && this.pc.iceConnectionState === 'disconnected') this._connectionDead();
        }, DISCONNECT_GRACE);
      }
    };
    return p;
  }

  _bindChannel(channel) {
    this.dc = channel;
    channel.binaryType = 'arraybuffer';
    channel.addEventListener('open', () => {
      if (this.dc !== channel) return;
      console.log('[dc] open');
      this.wasConnected = true;
      this.reconnPending = false;
      this._stopTrying();
      this._cancelDeadTimer();
      this._emit('statechange', { kind: 'connected' });
      this._emit('channelopen', channel);
    });
    channel.addEventListener('close', () => {
      if (this.dc !== channel) return;      /* a re-pair already replaced it */
      console.log('[dc] closed');
      this._emit('channelclose');
      this._connectionDead();
    });
    channel.addEventListener('message', (ev) => {
      for (const heard of this._heard) heard();
      if (typeof ev.data !== 'string') return;
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg && msg.type === 'PING') { try { channel.send('{"type":"PONG"}'); } catch (e) { /* closing */ } }
      if (msg && /^ICE_(NUDGE|RESTART_OFFER|RESTART_ANSWER)$/.test(msg.type)) this._handleIceRestartMsg(msg);
    });
  }

  async _gather(pc, label) {
    const t = Date.now();
    const how = await gatherEnough(pc, this.gather);
    const n = countCandidates(pc.localDescription && pc.localDescription.sdp);
    console.log('[ice] ' + label + ':', n, 'addresses,', how, 'after', Date.now() - t, 'ms');
    if (n === 0) console.warn('[ice] ' + label + ' has no addresses - it cannot connect');
    return pc.localDescription.sdp;
  }

  /* ---------- with a path to the other page (meeting.js) ----------
     Descriptions go out at once and the addresses follow as the browser finds them, so nothing waits
     for a slow STUN server. `send` takes { k: 'offer' | 'answer', sdp } and { k: 'addr', c }. */

  async startOffer(send) {
    this.resetPeer();
    this.isInviter = true;
    const pc = this.pc = this._newPC();
    this._bindChannel(pc.createDataChannel(this.channelLabel, { ordered: true }));
    await this._describe(pc, 'offer', send);
  }

  async takeOffer(sdp, send) {
    this.resetPeer();
    this.isInviter = false;
    const pc = this.pc = this._newPC();
    pc.ondatachannel = (ev) => { if (!this._stale(pc)) this._bindChannel(ev.channel); };
    await pc.setRemoteDescription({ type: 'offer', sdp });
    if (this._stale(pc)) return;
    this._flushEarly();
    await this._describe(pc, 'answer', send);
  }

  async takeAnswer(sdp) {
    if (!this.awaitingReply) return;
    const pc = this.pc;
    await pc.setRemoteDescription({ type: 'answer', sdp });
    if (!this._stale(pc)) this._flushEarly();
  }

  takeAddress(candidate) {
    if (!this.pc) return;
    if (!this.pc.remoteDescription) { this._early.push(candidate); return; }
    this.pc.addIceCandidate(candidate).catch((e) => console.log('[ice] address not used:', e.message));
  }

  _flushEarly() {
    for (const candidate of this._early.splice(0)) this.takeAddress(candidate);
  }

  async _describe(pc, kind, send) {
    /* the description has to leave first: addresses found while it is being set wait for it */
    let waiting = [];
    pc.addEventListener('icecandidate', ({ candidate }) => {
      if (!candidate || !candidate.candidate || this._stale(pc)) return;
      const msg = { k: 'addr', c: { candidate: candidate.candidate, sdpMid: candidate.sdpMid, sdpMLineIndex: candidate.sdpMLineIndex } };
      if (waiting) waiting.push(msg); else send(msg);
    });
    const made = kind === 'offer' ? await pc.createOffer() : await pc.createAnswer();
    if (this._stale(pc)) return;
    await pc.setLocalDescription(made);
    if (this._stale(pc)) return;
    send({ k: kind, sdp: made.sdp });
    for (const msg of waiting) send(msg);
    waiting = null;
  }

  /** After a pause: is the other page still at the end of this connection? iOS kills the sockets of a suspended
      page and goes on reporting an open channel, so ask, and take any message as a yes. */
  probe(ms = 3000) {
    if (!this.isUp) return Promise.resolve(false);
    return new Promise((resolve) => {
      const done = (alive) => { clearTimeout(timer); this._heard.delete(heard); resolve(alive); };
      const heard = () => done(true);
      const timer = setTimeout(() => done(false), ms);
      this._heard.add(heard);
      try { this.dc.send('{"type":"PING"}'); } catch (e) { done(false); }
    });
  }

  /** The caller knows that the connection is gone (a probe went unanswered). */
  declareDead() { this._connectionDead(); }

  /* ---------- inviting side ---------- */

  /** Make a fresh invite. Resolves with { code, link, tag, isPublic }, or null if another call replaced it. */
  async createInvite() {
    this.resetPeer();
    this.isInviter = true;
    const pc = this.pc = this._newPC();
    this._bindChannel(pc.createDataChannel(this.channelLabel, { ordered: true }));
    await pc.setLocalDescription(await pc.createOffer());
    const sdp = await this._gather(pc, 'invite');
    if (this._stale(pc)) return null;
    const code = await encodeBlob({ t: 'o', sdp });
    if (this._stale(pc)) return null;
    this.inviteTag = inviteTag(code);
    return { code, link: this.pageUrl() + '#o=' + code, tag: this.inviteTag, isPublic: / typ srflx/.test(sdp) };
  }

  /** Apply a reply (link, bare code or parseCode() result). Throws with a message for the person. */
  async applyAnswer(input) {
    const parsed = typeof input === 'string' ? parseCode(input) : input;
    if (!parsed) throw new Error('there is no code in that text.');
    if (parsed.tag && parsed.tag !== this.inviteTag) {
      throw new Error('it answers a different invite than the one on this page. Send them the link shown here.');
    }
    if (this.pc && this._applying === this.pc && !this.wasConnected) {
      /* this reply is in use already: a second click or paste means "try again" */
      this._emit('statechange', { kind: 'connecting' });
      this._tryAgain();
      return;
    }
    if (!this.awaitingReply) throw new Error('this page has no invite waiting for a reply. Send them the link shown here.');
    const pc = this.pc;
    const msg = await readCode(parsed);
    if (msg.t !== 'a') throw new Error('that is an invite, not a reply.');
    if (this._stale(pc) || this._applying === pc) return;   /* the same reply can arrive twice, by two routes */
    this._applying = pc;
    try {
      await pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
    } catch (e) {
      this._applying = null;
      throw e;
    }
    this._emit('statechange', { kind: 'connecting' });
    this._keepTrying(pc, INVITE_PATIENCE);
  }

  /* ---------- replying side ---------- */

  /** Answer an invite (link, bare code or parseCode() result). Resolves like createInvite(). */
  async answerInvite(input) {
    const parsed = typeof input === 'string' ? parseCode(input) : input;
    if (!parsed) throw new Error('there is no code in that text.');
    const msg = await readCode(parsed);
    if (msg.t !== 'o') throw new Error('that is a reply, not an invite.');
    this.resetPeer();
    this.isInviter = false;
    const pc = this.pc = this._newPC();
    pc.ondatachannel = (ev) => { if (!this._stale(pc)) this._bindChannel(ev.channel); };
    await pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    this._keepTrying(pc, REPLY_PATIENCE);
    const sdp = await this._gather(pc, 'reply');
    if (this._stale(pc)) return null;
    const code = await encodeBlob({ t: 'a', sdp });
    if (this._stale(pc)) return null;
    const link = this.pageUrl() + '#a=' + code + '&i=' + inviteTag(parsed.code);
    return { code, link, tag: inviteTag(parsed.code), isPublic: / typ srflx/.test(sdp) };
  }

  /* ---------- keep trying until the other side is there ----------
     A browser starts connecting as soon as it has both descriptions. The replying side has them
     first, while its reply is still on its way back by hand, and Chromium drops the attempt after
     15 s without an answer. Across two home routers that is fatal: each router lets packets in only
     from an address its own side is sending to, so once the replying side is silent the inviter's
     packets are thrown away. Handing the browser the same addresses again, renumbered so it does not
     skip them as duplicates, starts another round. */

  _keepTrying(pc, patience) {
    this._stopTrying();
    this._retry = { pc, until: Date.now() + patience, round: 0, timer: setInterval(() => this._tryAgain(), RETRY_CHECK) };
  }

  _stopTrying() {
    if (this._retry) clearInterval(this._retry.timer);
    this._retry = null;
  }

  _tryAgain() {
    const r = this._retry;
    if (!r || this._stale(r.pc) || this.wasConnected) return;
    if (!/^(disconnected|failed)$/.test(r.pc.iceConnectionState)) return;
    if (Date.now() > r.until) {
      this._stopTrying();
      this._emit('statechange', { kind: 'failed' });
      return;
    }
    r.round++;
    console.log('[ice] no answer yet, round', r.round + 1);
    this._emit('statechange', { kind: 'retrying' });
    const sdp = (r.pc.remoteDescription && r.pc.remoteDescription.sdp) || '';
    const mid = (sdp.match(/a=mid:(\S+)/) || [])[1];
    /* only the addresses of the original description: remoteDescription also lists the ones added here */
    if (!r.sdp) r.sdp = sdp;
    for (const candidate of freshCandidates(r.sdp, r.round)) {
      r.pc.addIceCandidate({ candidate, sdpMid: mid }).catch((e) => console.log('[ice] retry:', e.message));
    }
  }

  /* ---------- connection death + recovery ----------
     iOS suspends a backgrounded tab; ICE consent expires (~30s) and the
     connection dies while the PAGE and its state survive. On resume the
     app detects the corpse (via 'statechange' kind:'dead') and offers a
     same-page re-pair instead of a reload: one side makes a fresh invite,
     the other pastes or scans it into the page it already has open. If the
     data channel itself is still open (brief blip / network change), the
     inviter first attempts an ICE restart negotiated OVER the channel - the
     channel is its own signaling path while it lives. */

  _cancelDeadTimer() {
    if (this.deadTimer) { clearTimeout(this.deadTimer); this.deadTimer = null; }
  }

  _connectionDead() {
    if (this.reconnPending || !this.wasConnected) return;
    this.reconnPending = true;
    this._cancelDeadTimer();
    console.log('[reconn] connection declared dead');
    this._emit('statechange', { kind: 'dead' });
  }

  /** Tear down the current peer connection + data channel; keep listeners. */
  resetPeer() {
    this._cancelDeadTimer();
    this._stopTrying();
    const { dc, pc } = this;
    this.dc = null; this.pc = null;       /* first, so that events from the old pair are ignored */
    this._early = [];
    this.inviteTag = null; this.wasConnected = false; this.reconnPending = false;
    try { if (dc) dc.close(); } catch (e) {}
    try { if (pc) pc.close(); } catch (e) {}
  }

  /**
   * Has the peer connection been replaced since `pc` was captured?
   *
   * Everything above and below awaits SDP work and address gathering, and
   * `resetPeer()` can land in the middle of that, because declaring the
   * connection dead is exactly what prompts the app to re-pair. Without this
   * check the code after the await runs against a connection that is closed or
   * already superseded: `this.dc.send()` on a null channel throws, the catch
   * reports it as another death, and a deliberate re-pair looks like a second
   * failure.
   */
  _stale(pc) {
    return this.pc !== pc;
  }

  /* Inviter-initiated ICE restart, signaled over the still-open data channel.
     The answerer never initiates (avoids offer glare); if it detects failure
     first it nudges the inviter instead. */
  async tryIceRestart() {
    if (!this.dc || this.dc.readyState !== 'open') { this._connectionDead(); return; }
    const pc = this.pc;
    this._cancelDeadTimer();
    this.deadTimer = setTimeout(() => this._connectionDead(), RESTART_DEADLINE);
    try {
      this._emit('statechange', { kind: 'reconnecting' });
      if (!this.isInviter) {
        console.log('[reconn] nudging inviter to restart ICE');
        this.dc.send(JSON.stringify({ type: 'ICE_NUDGE' }));
        return;
      }
      console.log('[reconn] attempting ICE restart over the data channel');
      pc.restartIce();
      await pc.setLocalDescription(await pc.createOffer({ iceRestart: true }));
      if (this._stale(pc)) { console.log('[reconn] restart abandoned: peer was reset'); return; }
      await this._gather(pc, 'restart offer');
      if (this._stale(pc)) { console.log('[reconn] restart abandoned: peer was reset'); return; }
      this.dc.send(JSON.stringify({ type: 'ICE_RESTART_OFFER', sdp: pc.localDescription.sdp }));
    } catch (e) {
      if (this._stale(pc)) { console.log('[reconn] restart abandoned: peer was reset'); return; }
      console.log('[reconn] ICE restart failed:', e.message);
      this._connectionDead();
    }
  }

  async _handleIceRestartMsg(msg) {
    const pc = this.pc;
    try {
      if (msg.type === 'ICE_NUDGE' && this.isInviter) { this.tryIceRestart(); return; }
      if (msg.type === 'ICE_RESTART_OFFER' && !this.isInviter) {
        this._cancelDeadTimer();
        this.deadTimer = setTimeout(() => this._connectionDead(), RESTART_DEADLINE);
        await pc.setRemoteDescription({ type: 'offer', sdp: String(msg.sdp || '') });
        await pc.setLocalDescription(await pc.createAnswer());
        if (this._stale(pc)) { console.log('[reconn] restart answer abandoned: peer was reset'); return; }
        await this._gather(pc, 'restart answer');
        if (this._stale(pc)) { console.log('[reconn] restart answer abandoned: peer was reset'); return; }
        this.dc.send(JSON.stringify({ type: 'ICE_RESTART_ANSWER', sdp: pc.localDescription.sdp }));
        return;
      }
      if (msg.type === 'ICE_RESTART_ANSWER' && this.isInviter) {
        await pc.setRemoteDescription({ type: 'answer', sdp: String(msg.sdp || '') });
        return;
      }
    } catch (e) {
      if (this._stale(pc)) { console.log('[reconn] restart negotiation abandoned: peer was reset'); return; }
      console.log('[reconn] restart negotiation failed:', e.message);
      this._connectionDead();
    }
  }

  /* The page is visible again after a pause (iOS suspends it when the person
     switches apps). Events were frozen meanwhile, so the state handlers
     above may never have fired: look at the connection directly. */
  checkAfterResume() {
    if (!this.pc) return;
    if (!this.wasConnected) { this._tryAgain(); return; }
    if (this.reconnPending) return;
    const pcDead = ['failed', 'closed', 'disconnected'].includes(this.pc.connectionState);
    const dcDead = !this.dc || this.dc.readyState !== 'open';
    if (dcDead) this._connectionDead();
    else if (pcDead) this.tryIceRestart();
  }
}
