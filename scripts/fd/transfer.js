// scripts/fd/transfer.js
// FileDrop transfer protocol v3: sends a list of files over one ordered message channel.
// Pure ES module with no DOM, WebRTC or file-system code. It talks to an injected
// ChannelAdapter and StorageSink (see PROTOCOL.md) and to Web Crypto. The tests in
// tests/transfer.test.mjs pin the behaviour described in PROTOCOL.md.

export const VERSION = 3;

const HEADER = 40;                        // bytes before the payload of a chunk frame
const KIND_CHUNK = 2;                     // v2 used 0 and 1, so a v2 page ignores these frames
const CHUNK = 128 * 1024;                 // payload bytes per frame, unless the channel allows less
const BLOCK = 2 * 1024 * 1024;            // bytes read from a file at a time
const READ_AHEAD = 4;                     // blocks being read and hashed ahead of the one being sent
const BUF_HIGH = 4 * 1024 * 1024;         // stop filling the channel above this many queued bytes
const BUF_LOW = 1 * 1024 * 1024;          // start again below this
const WINDOW_MIN = 256 * 1024;            // bytes sent but not yet stored by the receiver: at first,
const WINDOW_MAX = 16 * 1024 * 1024;      // and at most (see Pace)
const WINDOW_GROWTH = 1.3;                // how far the limit may run ahead of what the link carries
const ACK_BYTES = 128 * 1024;             // the receiver reports progress after this many bytes,
const ACK_MS = 250;                       // or this long after its last report
const FILES_PER_MESSAGE_CHARS = 40000;    // file-list text per control message
const MAX_REWINDS = 5;                    // give up when the same chunk keeps arriving damaged

export function chunkCount(size, chunkSize) {
  return Math.ceil(size / chunkSize);
}

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** An id for the list: the same files chosen again get the same id, without reading them. */
async function collectionId(files) {
  const text = JSON.stringify(files.map((f) => [f.name, f.size, f.file.lastModified || 0]));
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))).slice(0, 32);
}

/** A file item is a File, or { file, path } when it comes from a folder. */
function normalize(item) {
  const file = item && item.file ? item.file : item;
  return { file, name: (item && item.path) || file.name, size: file.size, mime: file.type || '' };
}

/* ---------- frame: kind u8, unused u8, file u16, chunk u32, SHA-256 (32 bytes), payload ---------- */

async function makeFrame(fid, index, bytes) {
  const frame = new Uint8Array(HEADER + bytes.byteLength);
  const view = new DataView(frame.buffer);
  frame[0] = KIND_CHUNK;
  view.setUint16(2, fid, true);
  view.setUint32(4, index, true);
  frame.set(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), 8);
  frame.set(bytes, HEADER);
  return frame.buffer;
}

function sameBytes(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return a.length === b.length;
}

/* ---------- shared by both ends: events, and a channel that can be replaced ---------- */

class Endpoint {
  constructor() {
    this._listeners = Object.create(null);
    this._channel = null;
    this._open = false;
  }

  on(event, cb) {
    (this._listeners[event] || (this._listeners[event] = [])).push(cb);
    return this;
  }

  _emit(event, payload) {
    for (const cb of this._listeners[event] || []) cb(payload);
  }

  _bind(channel) {
    this._channel = channel;
    this._open = true;
    channel.onMessage((data) => { if (this._channel === channel) this._onData(data); });
    channel.onClose(() => {
      if (this._channel !== channel) return;
      this._open = false;
      this._onClosed();
    });
  }

  _onClosed() {}

  _say(message) {
    if (!this._open) return;
    try { this._channel.send(JSON.stringify(message)); } catch { /* closing: resume() repeats what matters */ }
  }
}

/**
 * How many bytes may be on their way at once. A browser that is handed megabytes at once floods the
 * link, loses packets, and then stays slow for a long time: on a 100 Mbit/s link with a 40 ms round
 * trip, 1 MB up front brought the rate down to 60 KB/s. So the limit starts low and follows the link:
 * the bytes delivered per round trip, plus a margin that lets it grow while there is room.
 */
class Pace {
  constructor() {
    this.limit = WINDOW_MIN;
    this._trip = Infinity;    // shortest round trip so far, in ms
    this._probe = null;       // the chunk being timed
  }

  sent(sent, acked) {
    if (!this._probe) this._probe = { at: performance.now(), from: acked, until: sent };
  }

  acked(acked) {
    const probe = this._probe;
    if (!probe || acked < probe.until) return;
    this._probe = null;
    const ms = Math.max(1, performance.now() - probe.at);
    this._trip = Math.min(this._trip, ms);
    const carried = (acked - probe.from) * this._trip / ms;
    this.limit = Math.min(WINDOW_MAX, Math.max(WINDOW_MIN, WINDOW_GROWTH * carried));
  }
}

// ------------------------------------------------------------------- Sender
//
// Events: 'progress' { id, bytes, totalBytes }   bytes the receiver has checked and stored

export class Sender extends Endpoint {
  constructor(channel) {
    super();
    this._job = null;
    this._run = 0;          // the send loop stops as soon as this changes
    this._waiting = [];     // send loops parked until the buffer or the window has room
    this._bindSender(channel);
  }

  _bindSender(channel) {
    this._run++;
    this._pace = new Pace();
    this._bind(channel);
    try { channel.bufferedAmountLowThreshold = BUF_LOW; } catch { /* read-only in some adapters */ }
    channel.onBufferedAmountLow(() => this._wake());
    this._wake();
  }

  _onClosed() { this._run++; this._wake(); }

  _wake() { for (const go of this._waiting.splice(0)) go(); }

  /** Continue on a new channel. The receiver answers with the first chunk it still needs. */
  resume(channel) {
    this._bindSender(channel);
    if (this._job && this._job.id) this._offer(true);
  }

  /**
   * Send files as one collection. Resolves with { id, status } once it is over, where status is
   * 'done', 'declined' or 'failed' (then with a reason). A dropped channel does not end it.
   */
  async send(items) {
    if (this._job) throw new Error('A transfer is already running.');
    const files = Array.from(items, normalize);
    if (files.length > 65535) throw new Error('Too many files: the limit is 65,535 at a time.');
    let totalBytes = 0;
    for (const f of files) { f.start = totalBytes; totalBytes += f.size; }
    const chunkSize = Math.min(CHUNK, (this._channel.maxMessageSize || Infinity) - HEADER);
    const job = { id: null, files, totalBytes, chunkSize, sent: 0, acked: 0, finish: null };
    const over = new Promise((resolve) => { job.finish = resolve; });
    this._job = job;
    job.id = await collectionId(files);
    if (this._job === job) this._offer(false);
    return over;
  }

  _offer(resume) {
    const job = this._job;
    const list = job.files.map((f, fid) => ({ fid, name: f.name, size: f.size, mime: f.mime }));
    const first = this._takeBatch(list);
    this._say({
      type: 'OFFER', v: VERSION, id: job.id, resume, totalSize: job.totalBytes,
      chunkSize: job.chunkSize, nfiles: job.files.length, files: first,
    });
    while (list.length) this._say({ type: 'FILES', id: job.id, files: this._takeBatch(list) });
  }

  /* one control message must stay below the channel's message limit however many files there are */
  _takeBatch(list) {
    let chars = 0, n = 0;
    while (n < list.length && (n === 0 || chars < FILES_PER_MESSAGE_CHARS)) chars += JSON.stringify(list[n++]).length;
    return list.splice(0, n);
  }

  _end(status, reason) {
    const job = this._job;
    if (!job) return;
    this._job = null;
    this._run++;
    this._wake();
    job.finish(reason ? { id: job.id, status, reason } : { id: job.id, status });
  }

  _fail(reason) {
    if (this._job) this._say({ type: 'ABORT', id: this._job.id, from: 'sender', reason });
    this._end('failed', reason);
  }

  cancel(reason = 'cancelled by the sender') { this._fail(reason); }

  _onData(data) {
    if (typeof data !== 'string') return;
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    const job = this._job;
    if (!job || !msg || msg.id !== job.id) return;
    switch (msg.type) {
      case 'ACCEPT':
        this._pump(msg.fid, msg.index);
        break;
      case 'ACK':
        job.acked = msg.bytes;
        this._pace.acked(job.acked);
        this._emit('progress', { id: job.id, bytes: job.acked, totalBytes: job.totalBytes });
        this._wake();
        break;
      case 'DONE':
        this._emit('progress', { id: job.id, bytes: job.totalBytes, totalBytes: job.totalBytes });
        this._end('done');
        break;
      case 'DECLINE':
        this._end('declined');
        break;
      case 'ABORT':
        if (msg.from === 'receiver') this._end('failed', msg.reason);
        break;
      default:
        break;
    }
  }

  *_blocks(job, fid, index) {
    const per = Math.max(1, Math.floor(BLOCK / job.chunkSize));
    for (; fid < job.files.length; fid++, index = 0) {
      const n = chunkCount(job.files[fid].size, job.chunkSize);
      for (let i = index; i < n; i += per) yield { fid, from: i, to: Math.min(i + per, n) };
    }
  }

  async _readBlock(job, { fid, from, to }) {
    const { file, name, size } = job.files[fid];
    const start = from * job.chunkSize;
    let bytes;
    try {
      bytes = new Uint8Array(await file.slice(start, Math.min(to * job.chunkSize, size)).arrayBuffer());
    } catch {
      throw new Error('could not read ' + name + ' (was it moved or changed?)');
    }
    const frames = [];
    for (let i = from; i < to; i++) {
      const at = (i - from) * job.chunkSize;
      frames.push(makeFrame(fid, i, bytes.subarray(at, at + job.chunkSize)));
    }
    return Promise.all(frames);
  }

  /** Send everything from chunk `index` of file `fid` on. A later call replaces this one. */
  async _pump(fid, index) {
    const job = this._job, channel = this._channel, pace = this._pace, run = ++this._run;
    const live = () => run === this._run;
    this._wake();
    job.sent = job.acked = fid < job.files.length ? job.files[fid].start + index * job.chunkSize : job.totalBytes;
    const blocks = this._blocks(job, fid, index);
    const ahead = [];
    const readAhead = () => {
      while (ahead.length < READ_AHEAD) {
        const next = blocks.next();
        if (next.done) return;
        const reading = this._readBlock(job, next.value);
        reading.catch(() => {});      // reported when its turn comes
        ahead.push(reading);
      }
    };
    try {
      for (readAhead(); ahead.length; readAhead()) {
        const frames = await ahead.shift();
        for (const frame of frames) {
          while (live() && (channel.bufferedAmount >= BUF_HIGH || job.sent - job.acked >= pace.limit)) {
            await new Promise((resolve) => this._waiting.push(resolve));
          }
          if (!live()) return;
          channel.send(frame);
          job.sent += frame.byteLength - HEADER;
          pace.sent(job.sent, job.acked);
        }
      }
    } catch (err) {
      if (!live() || (err && err.name === 'InvalidStateError')) return;   // the channel is closing: resume() continues
      this._fail(err && err.message ? err.message : String(err));
    }
  }
}

// ----------------------------------------------------------------- Receiver
//
// Events: 'progress' { id, bytes, totalBytes }
//         'file'     { id, fid, name, blob }     blob is null when the sink wrote to disk
//         'done'     { id }
//         'failed'   { id, reason }              after accept()
//         'withdrawn'{ id }                      the offer on screen is no longer valid
//         'outdated' { v }                       the other page speaks another version

export class Receiver extends Endpoint {
  constructor(channel) {
    super();
    this._offerCb = null;
    this._incoming = null;    // offer whose file list is still arriving
    this._shown = null;       // offer waiting for accept() or decline()
    this._job = null;         // accepted collection
    this._doneId = null;      // last finished collection, in case its DONE got lost
    this._bind(channel);
  }

  /** cb(offer, accept, decline): call accept(sink) or decline() once the person has decided. */
  onOffer(cb) { this._offerCb = cb; }

  /** Continue on a new channel. The sender speaks first, by repeating its offer. */
  resume(channel) {
    this._incoming = null;
    this._bind(channel);
  }

  /** Give up on what is arriving or on offer. */
  cancel(reason) {
    if (this._shown) this._onAbort({ id: this._shown.id });
    if (this._job) this._drop(this._job, reason);
  }

  _onData(data) {
    if (typeof data !== 'string') { this._onChunk(data); return; }
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (!msg) return;
    if (msg.type === 'OFFER' || msg.type === 'COLLECTION_OFFER') this._onOffer(msg);
    else if (msg.type === 'FILES' && this._incoming && this._incoming.id === msg.id) {
      this._incoming.files.push(...msg.files);
      this._present();
    } else if (msg.type === 'ABORT' && msg.from === 'sender') this._onAbort(msg);
  }

  _onOffer(msg) {
    this._incoming = null;
    if (msg.v !== VERSION) {
      this._say({ type: 'COLLECTION_DECLINE', id: msg.id });
      this._emit('outdated', { v: msg.v });
      return;
    }
    if (msg.resume && msg.id === this._doneId) { this._say({ type: 'DONE', id: msg.id }); return; }
    if (this._job && this._job.id === msg.id && this._job.chunkSize === msg.chunkSize) {
      if (this._job.ready) this._askFromHere(this._job);     // otherwise accept() is still opening the sink
      return;
    }
    if (this._shown && this._shown.id === msg.id) return;    // still on screen
    this._incoming = msg;
    this._present();
  }

  _present() {
    const offer = this._incoming;
    if (offer.files.length < offer.nfiles) return;
    this._incoming = null;
    if (this._job) this._drop(this._job, 'the sender started over');
    if (this._shown) this._emit('withdrawn', { id: this._shown.id });
    this._shown = offer;
    const decline = () => {
      if (this._shown !== offer) return;
      this._shown = null;
      this._say({ type: 'DECLINE', id: offer.id });
    };
    if (this._offerCb) this._offerCb(offer, (sink) => this._accept(offer, sink), decline);
  }

  _onAbort(msg) {
    if (this._shown && this._shown.id === msg.id) {
      this._shown = null;
      this._emit('withdrawn', { id: msg.id });
    }
    if (this._job && this._job.id === msg.id) this._drop(this._job, msg.reason);
  }

  async _accept(offer, sink) {
    if (this._shown !== offer) return;
    this._shown = null;
    const job = {
      id: offer.id, files: offer.files, totalBytes: offer.totalSize, chunkSize: offer.chunkSize, sink,
      ready: false, fid: 0, index: 0,          // the next chunk needed; everything before it is stored
      handle: null, bytes: 0, ackedBytes: 0, ackedAt: 0, asked: false, rewinds: 0,
      work: Promise.resolve(),                 // chunks are checked in parallel and stored in order
    };
    this._job = job;
    try {
      await sink.begin(offer);
    } catch (err) {
      if (this._job !== job) return;
      if (err && err.name === 'AbortError') {  // the person closed the save dialog
        this._job = null;
        this._say({ type: 'DECLINE', id: job.id });
        this._emit('failed', { id: job.id, reason: 'no place to save was chosen' });
      } else this._fail(job, err);
      return;
    }
    if (this._job !== job) return;
    job.ready = true;
    this._queue(job, () => this._advance(job));
    this._askFromHere(job);
  }

  _queue(job, step) {
    job.work = job.work.then(() => (this._job === job ? step() : undefined)).catch((err) => this._fail(job, err));
  }

  _askFromHere(job) {
    this._queue(job, () => this._say({ type: 'ACCEPT', id: job.id, fid: job.fid, index: job.index }));
  }

  _onChunk(buffer) {
    const job = this._job;
    if (!job || !job.ready || buffer.byteLength < HEADER) return;
    const view = new DataView(buffer);
    if (view.getUint8(0) !== KIND_CHUNK) return;
    const fid = view.getUint16(2, true), index = view.getUint32(4, true);
    const payload = new Uint8Array(buffer, HEADER);
    const digest = crypto.subtle.digest('SHA-256', payload);
    this._queue(job, async () => {
      const got = new Uint8Array(await digest);
      if (fid < job.fid || (fid === job.fid && index < job.index)) return;       // already stored
      if (fid !== job.fid || index !== job.index) { this._rewind(job); return; }  // something is missing
      const expected = Math.min(job.chunkSize, job.files[fid].size - index * job.chunkSize);
      if (payload.length !== expected || !sameBytes(got, new Uint8Array(buffer, 8, 32))) {
        if (++job.rewinds > MAX_REWINDS) throw new Error('the data keeps arriving damaged');
        job.asked = false;
        this._rewind(job);
        return;
      }
      job.asked = false;
      if (!job.handle) job.handle = await job.sink.openFile(job.files[fid]);
      await job.sink.write(job.handle, index * job.chunkSize, payload);
      job.index++;
      job.bytes += payload.length;
      job.rewinds = 0;
      const now = Date.now();
      if (job.bytes - job.ackedBytes >= ACK_BYTES || now - job.ackedAt >= ACK_MS) {
        job.ackedBytes = job.bytes;
        job.ackedAt = now;
        this._say({ type: 'ACK', id: job.id, bytes: job.bytes });
        this._emit('progress', { id: job.id, bytes: job.bytes, totalBytes: job.totalBytes });
      }
      await this._advance(job);
    });
  }

  /* ask the sender, once, to go back to the first chunk that is missing */
  _rewind(job) {
    if (job.asked) return;
    job.asked = true;
    this._say({ type: 'ACCEPT', id: job.id, fid: job.fid, index: job.index });
  }

  /* close the current file if it is complete, pass over empty files, and finish after the last */
  async _advance(job) {
    while (job.fid < job.files.length) {
      const meta = job.files[job.fid];
      if (job.index < chunkCount(meta.size, job.chunkSize)) return;
      if (!job.handle) job.handle = await job.sink.openFile(meta);
      const result = await job.sink.closeFile(job.handle);
      job.handle = null;
      job.fid++;
      job.index = 0;
      this._emit('file', { id: job.id, fid: meta.fid, name: meta.name, blob: result ? result.blob : null });
    }
    await job.sink.finish();
    this._doneId = job.id;
    this._job = null;
    this._say({ type: 'DONE', id: job.id });
    this._emit('progress', { id: job.id, bytes: job.totalBytes, totalBytes: job.totalBytes });
    this._emit('done', { id: job.id });
  }

  _drop(job, reason) {
    if (this._job !== job) return;
    this._job = null;
    Promise.resolve(job.sink.abort()).catch(() => {});
    this._emit('failed', { id: job.id, reason });
  }

  _fail(job, err) {
    if (this._job !== job) return;
    const reason = err && err.message ? err.message : String(err);
    this._say({ type: 'ABORT', id: job.id, from: 'receiver', reason: 'the other side could not save it: ' + reason });
    this._drop(job, reason);
  }
}
