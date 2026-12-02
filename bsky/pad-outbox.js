/**
 * pad-outbox.js — carries a pad's content over ATProto itself.
 *
 * Each participant keeps ONE record in their own repo:
 *
 *   at://<their did>/com.austegard.pad.outbox/<docId>
 *
 * holding the whole Yjs document state, AES-GCM encrypted with a key that
 * lives only in the share link's #fragment (browsers never send fragments
 * to any server). Readers fetch every participant's record and merge them;
 * Yjs updates commute and are idempotent, so the order and repetition of
 * reads does not matter, and nobody has to be online at the same time.
 *
 * Who participates: the pad's owner (the "root", whose DID is the share
 * link's ?peer=) plus anyone whose outbox record carries
 *   ref: at://<root did>/com.austegard.pad.outbox/<docId>
 * found through the Constellation backlink index.
 *
 * What is public: that a record exists, its size, its update times and
 * which DIDs reference which root. What is not: the text, which is only
 * ciphertext without the fragment key.
 *
 * Reads are unauthenticated getRecord calls, so a guest can read without
 * logging in. Writes need a session (via AtprotoRTC's _pdsCall) and are
 * throttled: putRecord costs 2 of the PDS's 5000 points/hour.
 *
 * PAD SPACES (with the `space` option): the records move out of the public
 * repos into one ATProto space per pad,
 *
 *   at:space/<root did>/com.austegard.pad/<docId>
 *
 * a memberspace the root creates on Share, with publicRead and publicWrite:
 * anyone holding the link can read it without signing in and write into it
 * once signed in, and nobody can list it without knowing the docId. Each
 * participant's record is in their own repo in that space, still sealed with
 * the fragment key. The space's writer set replaces Constellation for finding
 * participants. Reads go through the anonymous SpaceReader from the bundled
 * SDK, with listRecords (getRecord would need the writer's #atproto_kem key,
 * which most DID documents do not publish yet). A PDS accepts a write into a
 * space that does not exist without complaint, so a guest writes into the pad
 * space only once a read has found it, and a pad nobody moved yet keeps the
 * public path. Public records are still read, so pads shared before this
 * keep working; a writer's first space write deletes its public record.
 */

export const COLLECTION = 'com.austegard.pad.outbox';
export const SPACE_TYPE = 'com.austegard.pad';
const enc = new TextEncoder();

/* ---------- base64url ---------- */

export function b64u(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64u(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/* ---------- key + sealing ---------- */

/** A fresh 256-bit key as base64url, for the link fragment. */
export function newKeyString() {
  return b64u(crypto.getRandomValues(new Uint8Array(32)));
}

export async function importKey(keyString) {
  const raw = unb64u(keyString);
  if (raw.length !== 32) throw new Error('pad key must be 32 bytes');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

const canCompress = typeof CompressionStream !== 'undefined';
async function pipe(bytes, stream) {
  const buf = await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Encrypt `bytes` for document `docId`. The docId is bound in as AAD, so a
 * record cannot be replayed as the content of a different pad.
 */
export async function seal(key, docId, bytes) {
  const z = canCompress;
  const plain = z ? await pipe(bytes, new CompressionStream('deflate-raw')) : bytes;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(docId) }, key, plain));
  return { v: 1, z, iv: b64u(iv), ct: b64u(ct) };
}

/** Inverse of seal. Throws on a wrong key, wrong docId or tampering. */
export async function unseal(key, docId, rec) {
  if (rec.v !== 1) throw new Error('unknown outbox version ' + rec.v);
  const plain = new Uint8Array(await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: unb64u(rec.iv), additionalData: enc.encode(docId) }, key, unb64u(rec.ct)));
  if (!rec.z) return plain;
  if (!canCompress) throw new Error('this browser cannot decompress pad records');
  return pipe(plain, new DecompressionStream('deflate-raw'));
}

/* ---------- network ---------- */

/* Every request is bounded and uncached. A request that never settles would
   otherwise stall the poll loop until a reload; and the PDS sends no
   Cache-Control, which leaves room for a browser or proxy to reuse a stale
   getRecord. */
const TIMEOUT_MS = 10000;
function withTimeout(promise, ms, what) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(what + ' timed out')), ms); })])
    .finally(() => clearTimeout(t));
}
function getJson(url) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const t = setTimeout(() => ctl && ctl.abort(), TIMEOUT_MS);
  return fetch(url, { cache: 'no-store', signal: ctl ? ctl.signal : undefined })
    .catch((e) => { throw new Error(e.name === 'AbortError' ? 'request timed out' : e.message); })
    .finally(() => clearTimeout(t));
}

/* ---------- the outbox ---------- */

export class PadOutbox {
  /**
   * @param {Object} o
   * @param {Object} o.Y          the Yjs module
   * @param {Y.Doc}  o.ydoc
   * @param {string} o.docId      also the record key
   * @param {CryptoKey} o.key
   * @param {string} o.rootDid    owner of the pad (the share link's peer)
   * @param {Object} o.rtc        AtprotoRTC: me + _pdsCall for writes, resolvePds for reads
   * @param {*}      o.origin     transaction origin for applied remote state
   * @param {Function} [o.onStatus]  (status) => void, see this.status
   * @param {number} [o.pollMs=4000]
   * @param {number} [o.discoverMs=20000]
   * @param {number} [o.publishMs=5000]  minimum gap between writes
   * @param {Object} [o.space]  enables the pad space: { lib: URL of the
   *                 lex-space bundle, allowHttp: true for a local PDS }
   */
  constructor(o) {
    Object.assign(this, {
      pollMs: 4000, discoverMs: 20000, publishMs: 5000, onStatus: () => {}, space: null
    }, o);
    this.rootUri = `at://${this.rootDid}/${COLLECTION}/${this.docId}`;
    this.sources = new Map();     /* did -> { pds, cid, error } */
    this.sources.set(this.rootDid, { pds: null, cid: null, error: null });
    /* pad space: null = not checked yet, 'ready', 'missing' */
    this.spaceUri = `at:space/${this.rootDid}/${SPACE_TYPE}/${this.docId}`;
    this.spaceState = null;
    this.spaceSources = new Map();   /* did -> { cid, error } */
    this.spaceSources.set(this.rootDid, { cid: null, error: null });
    this._spaceWrites = true;        /* false once the session turned out to lack space access */
    this._publicCleared = false;
    this._rootFound = { space: null, public: null };
    this.publishing = false;
    this.status = { rootFound: null, readers: 0, lastPublish: null, lastError: null, merged: 0, via: null, space: null };
    this._timer = null;
    this._lastDiscover = 0;
    this._lastPublishAt = 0;
    this._publishTimer = null;
    this._dirty = false;
    this._running = false;
  }

  _emit(patch) { Object.assign(this.status, patch); this.onStatus(this.status); }

  /* ----- reading ----- */

  async _pds(did) {
    const s = this.sources.get(did);
    if (s && s.pds) return s.pds;
    const pds = await withTimeout(this.rtc.constructor.resolvePds(did), TIMEOUT_MS, 'PDS lookup');
    if (s) s.pds = pds;
    return pds;
  }

  /** Read one participant's record; merge it if it changed. */
  async readSource(did) {
    const s = this.sources.get(did);
    const pds = await this._pds(did);
    const q = new URLSearchParams({ repo: did, collection: COLLECTION, rkey: this.docId });
    const r = await getJson(pds + '/xrpc/com.atproto.repo.getRecord?' + q);
    if (r.status === 400 || r.status === 404) {   /* RecordNotFound comes back as 400 */
      if (did === this.rootDid) this._root('public', false);
      return false;
    }
    if (!r.ok) throw new Error('getRecord ' + r.status);
    const j = await r.json();
    if (did === this.rootDid) this._root('public', true);
    if (j.cid && j.cid === s.cid) return false;
    const update = await unseal(this.key, this.docId, j.value || {});
    this.Y.applyUpdate(this.ydoc, update, this.origin);
    s.cid = j.cid;
    this._emit({ merged: this.status.merged + 1 });
    return true;
  }

  /** The root's record was found (or not) in one place; rootFound is true if either has it. */
  _root(where, found) {
    this._rootFound[where] = found;
    const { space, public: pub } = this._rootFound;
    this._emit({ rootFound: space || pub ? true : (space === false || pub === false ? false : null) });
  }

  /* ----- the pad space ----- */

  async _reader() {
    if (this._spaceReader) return this._spaceReader;
    const { SpaceReader, l, createDidResolver } = await import(this.space.lib);
    const schema = l.space('any', SPACE_TYPE, [l.record('any', COLLECTION, l.object({}))]);
    /* no delegation token: the space is publicRead, so a guest reads without signing in */
    this._spaceReader = SpaceReader.openSpace(schema, this.spaceUri, {
      didResolver: createDidResolver({ allowHttp: !!this.space.allowHttp })
    });
    return this._spaceReader;
  }

  /** Find the pad space's writers; settles spaceState. */
  async discoverSpace() {
    const reader = await this._reader();
    try {
      for await (const w of reader.writers()) {
        if (!w.repo || !/#repoWrite$/.test(w.$type || '')) continue;
        if (!this.spaceSources.has(w.repo)) this.spaceSources.set(w.repo, { cid: null, error: null });
      }
    } catch (e) {
      if (e && (e.error === 'SpaceNotFound' || e.error === 'SpaceDeleted')) {
        this.spaceState = 'missing';
        this._root('space', false);
        this._emit({ space: 'missing' });
        return;
      }
      throw e;
    }
    this.spaceState = 'ready';
    this._emit({ space: 'ready' });
  }

  /** Read one participant's record in the pad space; merge it if it changed. */
  async readSpaceSource(did) {
    const reader = await this._reader();
    const s = this.spaceSources.get(did);
    const list = async (excludeValues) => {
      try {
        const res = await withTimeout(reader.listRecords({ repo: did, collection: COLLECTION, limit: 10, excludeValues }), TIMEOUT_MS, 'space read');
        return (res.body.records || []).find(r => r.rkey === this.docId) || null;
      } catch (e) {
        if (e && (e.error === 'RepoNotFound' || e.error === 'RecordNotFound')) return null;
        throw new Error('space read ' + (e.error || e.message));
      }
    };
    /* the cid first, the value only when it changed: a pad can be hundreds of KB */
    let rec = await list(true);
    if (did === this.rootDid) this._root('space', !!rec);
    if (!rec || rec.cid === s.cid) return false;
    if (!rec.value) rec = await list(false);
    if (!rec || !rec.value) return false;
    const update = await unseal(this.key, this.docId, rec.value);
    this.Y.applyUpdate(this.ydoc, update, this.origin);
    s.cid = rec.cid;
    this._emit({ merged: this.status.merged + 1 });
    return true;
  }

  /** The root makes the pad space on first publish. False when this session cannot. */
  async _ensureSpace() {
    if (this.spaceState === 'ready') return true;
    try {
      await this.rtc._pdsCall('com.atproto.space.createSpace', {
        method: 'POST',
        body: {
          spaceType: SPACE_TYPE, skey: this.docId,
          /* anyone with the link reads it, and writes once signed in; the AES key still guards the text */
          policy: { $type: 'com.atproto.memberspace.policy', publicRead: true, publicWrite: true }
        }
      });
      console.debug('[pad-outbox] created pad space', this.spaceUri);
    } catch (e) {
      if (e.error !== 'SpaceAlreadyExists') throw e;
    }
    this.spaceState = 'ready';
    this._emit({ space: 'ready' });
    return true;
  }

  /** Where our writes go: 'space' or 'public'. */
  async _target() {
    const me = this.rtc.me;
    if (!this.space || !this._spaceWrites || !me.session) return 'public';   /* app-password sessions cannot use spaces */
    if (me.did === this.rootDid) {
      try { await this._ensureSpace(); return 'space'; }
      catch (e) {
        console.debug('[pad-outbox] no pad space, publishing in public:', e.message);
        if (e.status === 401 || e.status === 403 || e.error === 'UnsupportedPolicy' || e.status === 501 || e.status === 404) this._spaceWrites = false;
        return 'public';
      }
    }
    if (this.spaceState === null) await this.discoverSpace().catch((e) => console.debug('[pad-outbox] discover space', e.message));
    return this.spaceState === 'ready' ? 'space' : 'public';
  }

  /** Find participants through Constellation backlinks to the root record. */
  async discover() {
    const q = 'https://constellation.microcosm.blue/xrpc/blue.microcosm.links.getBacklinks?' +
      new URLSearchParams({ subject: this.rootUri, source: COLLECTION + ':ref', limit: '100' });
    const r = await getJson(q);
    if (!r.ok) throw new Error('getBacklinks ' + r.status);
    const j = await r.json();
    for (const rec of (j.records || [])) {
      if (rec.rkey !== this.docId || this.sources.has(rec.did)) continue;
      this.sources.set(rec.did, { pds: null, cid: null, error: null });
    }
  }

  async pollOnce() {
    /* The first poll learns whether the pad space exists before it reads;
       after that, discovery runs beside the reads, never in front of them. */
    if (this.space && this.spaceState === null) {
      this._lastDiscover = Date.now();
      await this.discoverSpace().catch((e) => console.debug('[pad-outbox] discover space', e.message));
      this.discover().catch((e) => console.debug('[pad-outbox] discover', e.message));
    }
    if (!this._discovering && Date.now() - this._lastDiscover > this.discoverMs) {
      this._lastDiscover = Date.now();
      this._discovering = true;
      Promise.all([
        this.discover().catch((e) => console.debug('[pad-outbox] discover', e.message)),
        this.space ? this.discoverSpace().catch((e) => console.debug('[pad-outbox] discover space', e.message)) : null
      ]).finally(() => { this._discovering = false; });
    }
    let readers = 0, failed = null;
    const read = (map, fn) => [...map.keys()].map(async (did) => {
      try { await fn.call(this, did); map.get(did).error = null; readers++; }
      catch (e) {
        map.get(did).error = e.message;
        failed = e.message;
        console.debug('[pad-outbox] read', did, e.message);
      }
    });
    await Promise.all([
      ...read(this.sources, this.readSource),
      ...(this.space && this.spaceState === 'ready' ? read(this.spaceSources, this.readSpaceSource) : [])
    ]);
    /* lastError reflects the latest round, so a recovered network clears it */
    this._emit({ readers, lastError: failed, lastPoll: Date.now() });
  }

  start() {
    if (this._running) return;
    this._running = true;
    const gen = this._gen = (this._gen || 0) + 1;   /* kick() restarts; an older chain must die */
    const tick = async () => {
      if (!this._running || gen !== this._gen) return;
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        try { await this.pollOnce(); } catch (e) { console.debug('[pad-outbox] poll', e.message); }
      }
      if (this._running && gen === this._gen) this._timer = setTimeout(tick, this.pollMs);
    };
    tick();
  }

  stop() {
    this._running = false;
    clearTimeout(this._timer);
  }

  /** Poll now (e.g. on returning to the foreground). */
  kick() {
    if (!this._running) return;
    clearTimeout(this._timer);
    this._running = false;
    this.start();
  }

  /* ----- writing ----- */

  /** Allow writes. Publishes the current state straight away. */
  enablePublishing() {
    this.publishing = true;
    this._dirty = true;
    return this.flush();
  }

  /** Note a local change; writes at most once per publishMs. */
  markDirty() {
    if (!this.publishing) return;
    this._dirty = true;
    if (this._publishTimer) return;
    const wait = Math.max(0, this._lastPublishAt + this.publishMs - Date.now());
    this._publishTimer = setTimeout(() => { this._publishTimer = null; this.flush(); }, wait);
  }

  async flush() {
    if (!this.publishing || !this._dirty || !this.rtc.me || !this.rtc.me.did) return;
    this._dirty = false;
    this._lastPublishAt = Date.now();
    try {
      const sealed = await seal(this.key, this.docId, this.Y.encodeStateAsUpdate(this.ydoc));
      if (sealed.ct.length > 900000) throw new Error('pad too large to publish (~' + Math.round(sealed.ct.length / 1024) + ' KB)');
      const record = { $type: COLLECTION, doc: this.docId, ...sealed, updatedAt: new Date().toISOString() };
      const me = this.rtc.me.did;
      let via = await this._target();
      if (via === 'space') {
        try {
          await this.rtc._pdsCall('com.atproto.space.putRecord', {
            method: 'POST',
            body: { space: this.spaceUri, repo: me, collection: COLLECTION, rkey: this.docId, record }
          });
        } catch (e) {
          if (!(e.status === 401 || e.status === 403)) throw e;
          /* the session lacks the space scope: say so once, and publish in public */
          console.debug('[pad-outbox] space write refused, publishing in public:', e.message);
          this._spaceWrites = false;
          via = 'public';
        }
      }
      if (via === 'space') {
        if (!this.spaceSources.has(me)) this.spaceSources.set(me, { cid: null, error: null });
        if (!this._publicCleared) {
          /* the pad moved into its space: the public ciphertext leaves our repo */
          this._publicCleared = true;
          this.rtc._pdsCall('com.atproto.repo.deleteRecord', {
            method: 'POST', body: { repo: me, collection: COLLECTION, rkey: this.docId }
          }).catch((e) => console.debug('[pad-outbox] public copy delete', e.message));
        }
      } else {
        if (me !== this.rootDid) record.ref = this.rootUri;
        await this.rtc._pdsCall('com.atproto.repo.putRecord', {
          method: 'POST',
          body: { repo: me, collection: COLLECTION, rkey: this.docId, record }
        });
        if (!this.sources.has(me)) this.sources.set(me, { pds: this.rtc.me.pds, cid: null, error: null });
      }
      this._emit({ lastPublish: Date.now(), lastError: null, via });
    } catch (e) {
      this._dirty = true;   /* retry on the next change or flush */
      this._emit({ lastError: e.message });
      console.debug('[pad-outbox] publish', e.message);
    }
  }

  /** Stop writing and delete our record (the ciphertext leaves the PDS). */
  async unpublish() {
    this.publishing = false;
    clearTimeout(this._publishTimer); this._publishTimer = null;
    if (!this.rtc.me || !this.rtc.me.did) return;
    const me = this.rtc.me.did;
    if (this.space && this.rtc.me.session) {
      try {
        await this.rtc._pdsCall('com.atproto.space.deleteRecord', {
          method: 'POST',
          body: { space: this.spaceUri, repo: me, collection: COLLECTION, rkey: this.docId }
        });
      } catch (e) { console.debug('[pad-outbox] unpublish (space)', e.message); }
    }
    try {
      await this.rtc._pdsCall('com.atproto.repo.deleteRecord', {
        method: 'POST',
        body: { repo: me, collection: COLLECTION, rkey: this.docId }
      });
    } catch (e) { console.debug('[pad-outbox] unpublish', e.message); }
  }
}
