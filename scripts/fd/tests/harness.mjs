// Test harness for FileDrop transfer protocol v3.
// Provides an in-memory ChannelAdapter pair, a recording StorageSink, and
// File helpers, all matching scripts/fd/PROTOCOL.md exactly. No browser, no
// WebRTC. Used by transfer.test.mjs (and reusable by others).

import { webcrypto } from 'node:crypto';
import { File } from 'node:buffer';

// transfer.js references global `crypto` (works in browsers on secure origins).
// Node 20+ exposes it, but guarantee it for older runners.
if (!globalThis.crypto) globalThis.crypto = webcrypto;

export { File };

/**
 * A duplex message channel matching the ChannelAdapter interface. Pair two with
 * MockChannel.pair(). Frames are delivered asynchronously (microtask) so the
 * protocol's async flow is exercised realistically.
 *
 * Options:
 *   tap(frame, meta) -> frame | undefined | null   inspect/mutate/drop INbound
 *       frames (called on the receiving side). Return null to drop, a new frame
 *       to substitute, or undefined to pass through. Use to inject corruption.
 *   manualDrain: if true, bufferedAmount only decreases when drain() is called,
 *       so backpressure can be asserted deterministically.
 *   link = { latency, rate }: messages from this side take `latency` ms, behind each
 *       other at `rate` bytes per ms (both optional), instead of arriving at once.
 */
export class MockChannel {
  constructor(name) {
    this.name = name;
    this._peer = null;
    this._msgCb = null;
    this._closeCb = null;
    this._lowCb = null;
    this.bufferedAmount = 0;
    this.bufferedAmountLowThreshold = 0;
    this.maxMessageSize = Infinity;
    this.closed = false;
    this.sent = [];            // every frame this side sent (raw, pre-normalize)
    this.tap = null;
    this.manualDrain = false;
    this._pending = [];        // [{size}] awaiting manual drain
    this.link = null;
    this._onTheWay = [];
    this._linkFree = 0;        // when the link has passed on everything it was given
  }

  static pair() {
    const a = new MockChannel('A');
    const b = new MockChannel('B');
    a._peer = b;
    b._peer = a;
    return [a, b];
  }

  static sizeOf(data) {
    if (typeof data === 'string') return data.length;
    if (data instanceof ArrayBuffer) return data.byteLength;
    if (ArrayBuffer.isView(data)) return data.byteLength;
    return 0;
  }

  send(data) {
    if (this.closed) throw new Error(`send on closed channel ${this.name}`);
    this.sent.push(data);
    const size = MockChannel.sizeOf(data);
    this.bufferedAmount += size;
    if (this.manualDrain) this._pending.push(size);

    this._afterLink(size, () => {
      if (!this.manualDrain) this._drainOne(size);
      const peer = this._peer;
      if (!peer || peer.closed) return;

      let deliver;
      if (typeof data === 'string') {
        deliver = data;
      } else {
        // Normalize any binary to a standalone ArrayBuffer, per PROTOCOL.md.
        const u8 = ArrayBuffer.isView(data)
          ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          : new Uint8Array(data);
        deliver = u8.slice().buffer;
      }

      if (peer.tap) {
        const r = peer.tap(deliver, { from: this.name });
        if (r === null) return;         // drop
        if (r !== undefined) deliver = r;
      }
      if (peer._msgCb) peer._msgCb(deliver);
    });
  }

  _afterLink(size, arrive) {
    if (!this.link) { queueMicrotask(arrive); return; }
    const { latency = 0, rate = Infinity } = this.link, now = performance.now();
    this._linkFree = Math.max(now, this._linkFree) + size / rate;
    this._onTheWay.push(arrive);
    setTimeout(() => this._onTheWay.shift()(), this._linkFree - now + latency);
  }

  _drainOne(size) {
    const prevAbove = this.bufferedAmount > this.bufferedAmountLowThreshold;
    this.bufferedAmount = Math.max(0, this.bufferedAmount - size);
    const nowLow = this.bufferedAmount <= this.bufferedAmountLowThreshold;
    if (prevAbove && nowLow && this._lowCb) this._lowCb();
  }

  /** Manual backpressure relief: drain all pending queued bytes. */
  drain() {
    const pend = this._pending;
    this._pending = [];
    for (const size of pend) this._drainOne(size);
  }

  onMessage(cb) { this._msgCb = cb; }
  onClose(cb) { this._closeCb = cb; }
  onBufferedAmountLow(cb) { this._lowCb = cb; }

  /** Kill this channel and its peer (simulates a dropped WebRTC connection). */
  close() {
    if (this.closed) return;
    this.closed = true;
    if (this._closeCb) this._closeCb();
    const p = this._peer;
    if (p && !p.closed) {
      p.closed = true;
      if (p._closeCb) p._closeCb();
    }
  }

  /** The { fid, index } of every chunk frame this side sent. */
  chunksSent() {
    return this.sent.filter((f) => f instanceof ArrayBuffer).map((f) => {
      const view = new DataView(f);
      return { fid: view.getUint16(2, true), index: view.getUint32(4, true) };
    });
  }

  controlSent() {
    return this.sent
      .filter((f) => typeof f === 'string')
      .map((s) => { try { return JSON.parse(s); } catch { return { raw: s }; } });
  }
}

/**
 * A StorageSink that records everything into memory buffers, per the
 * StorageSink interface. Doubles as the reference MemorySink behavior for
 * cross-checking, and lets tests read back reconstructed bytes.
 */
export class RecordingSink {
  constructor() {
    this.began = null;
    this.files = new Map();   // fid -> { meta, buf: Uint8Array, writes: [[offset,len]], closed, blob }
    this.finished = false;
    this.aborted = false;
  }
  async begin(offer) { this.began = offer; }
  async openFile(fileMeta) {
    const buf = new Uint8Array(fileMeta.size);
    const rec = { meta: fileMeta, buf, writes: [], closed: false, blob: null };
    this.files.set(fileMeta.fid, rec);
    return rec;
  }
  async write(handle, offset, bytes) {
    const u8 = ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new Uint8Array(bytes);
    handle.buf.set(u8, offset);
    handle.writes.push([offset, u8.length]);
  }
  async closeFile(handle) {
    handle.closed = true;
    handle.blob = new Blob([handle.buf], { type: handle.meta.mime || 'application/octet-stream' });
    return { blob: handle.blob };
  }
  async finish() { this.finished = true; return { files: this.files.size }; }
  async abort() { this.aborted = true; }

  bytesFor(fid) { return this.files.get(fid).buf; }
}

/** Build a File from a Uint8Array/string. */
export function makeFile(data, name = 'f.bin', mime = 'application/octet-stream') {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return new File([bytes], name, { type: mime });
}

/** Deterministic pseudo-random bytes (no Math.random — reproducible vectors). */
export function pseudoBytes(n, seed = 1) {
  const out = new Uint8Array(n);
  let x = (seed >>> 0) || 1;
  for (let i = 0; i < n; i++) {
    // xorshift32
    x ^= x << 13; x >>>= 0;
    x ^= x >> 17;
    x ^= x << 5; x >>>= 0;
    out[i] = x & 0xff;
  }
  return out;
}

/** Await until predicate() is true or timeout. Drives the microtask queue. */
export async function until(predicate, { timeout = 2000, label = 'condition' } = {}) {
  const start = Date.now();
  while (!predicate()) {
    await new Promise((r) => setTimeout(r, 0));
    if (Date.now() - start > timeout) throw new Error(`timeout waiting for ${label}`);
  }
}

/**
 * Wire a Sender and Receiver over a fresh pair, accepting every offer into `sink`.
 * `events` collects what the receiver emitted, as [name, payload].
 */
export function connect({ Sender, Receiver, sink = new RecordingSink(), accept = true } = {}) {
  const [chanS, chanR] = MockChannel.pair();
  const receiver = new Receiver(chanR);
  const sender = new Sender(chanS);
  const events = [];
  for (const name of ['progress', 'file', 'done', 'failed', 'withdrawn', 'outdated']) receiver.on(name, (p) => events.push([name, p]));
  const offers = [];
  receiver.onOffer((offer, yes, no) => { offers.push({ offer, yes, no }); if (accept) yes(sink); });
  /** Drop the connection and pair the same two ends again. */
  const reconnect = () => {
    const [s2, r2] = MockChannel.pair();
    receiver.resume(r2);
    sender.resume(s2);
    return [s2, r2];
  };
  return { sender, receiver, sink, chanS, chanR, events, offers, reconnect, names: () => events.map(([n]) => n) };
}

/** Resolve to the promise's value, or to 'STALLED' if it takes longer than `ms`. */
export function orStall(promise, ms = 3000) {
  let timer;
  return Promise.race([promise, new Promise((r) => { timer = setTimeout(() => r('STALLED'), ms); })]).finally(() => clearTimeout(timer));
}
