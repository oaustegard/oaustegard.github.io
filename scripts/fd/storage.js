// scripts/fd/storage.js
// Where received bytes go (the StorageSink interface in PROTOCOL.md).
//
//   MemorySink   collects each file in Blobs; closeFile() returns the finished Blob for a download.
//   FsaSink      writes to disk as the bytes arrive, through the File System Access API.
//
// Pure ES module: the two picker globals are read only when they are needed, so it also loads in Node.

const FLUSH = 4 * 1024 * 1024;    // bytes gathered before they go to a Blob or to the disk

function toUint8(data) {
  if (data instanceof Uint8Array) return data;
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return new Uint8Array(data);
}

/** Gathers small neighbouring writes and passes them on in large pieces through flush(offset, bytes). */
class Gather {
  constructor(flush) {
    this._flush = flush;
    this._parts = [];
    this._start = 0;
    this._length = 0;
  }

  async add(offset, data) {
    const bytes = toUint8(data);
    if (this._length && offset !== this._start + this._length) await this.flush();
    if (!this._length) this._start = offset;
    this._parts.push(bytes);
    this._length += bytes.length;
    if (this._length >= FLUSH) await this.flush();
  }

  async flush() {
    if (!this._length) return;
    const all = new Uint8Array(this._length);
    let at = 0;
    for (const p of this._parts) { all.set(p, at); at += p.length; }
    const start = this._start;
    this._parts = [];
    this._length = 0;
    await this._flush(start, all);
  }
}

// --- MemorySink -------------------------------------------------------
//
// Blobs, because a browser can move them out of the page's memory. One array per file would need
// the whole file as a single block of memory, and twice that while the download is prepared.

export class MemorySink {
  async begin() {}

  async openFile(meta) {
    const pieces = [];
    const gather = new Gather((offset, bytes) => { pieces.push({ offset, blob: new Blob([bytes]) }); });
    return { meta, pieces, gather };
  }

  async write(handle, offset, bytes) { await handle.gather.add(offset, bytes); }

  async closeFile({ meta, pieces, gather }) {
    await gather.flush();
    pieces.sort((a, b) => a.offset - b.offset);
    return { blob: new Blob(pieces.map((p) => p.blob), { type: meta.mime || 'application/octet-stream' }) };
  }

  async finish() {}
  async abort() {}
}

// --- FsaSink ------------------------------------------------------------

/** Folder and file names for a path sent by the other side: never absolute, never pointing upwards. */
export function safePath(name) {
  const parts = String(name).split(/[\\/]+/)
    .map((p) => p.replace(/[\u0000-\u001f<>:"|?*]/g, '_').replace(/[. ]+$/, ''))
    .filter(Boolean);
  return parts.length ? parts : ['file'];
}

export class FsaSink {
  constructor(opts = {}) {
    this.pickSaveFile = opts.pickSaveFile || ((suggestedName) => globalThis.showSaveFilePicker({ suggestedName }));
    this.pickDirectory = opts.pickDirectory || (() => globalThis.showDirectoryPicker({ mode: 'readwrite' }));
    this._dir = null;
    this._single = null;
    this._open = new Set();     // files being written, for abort()
  }

  /* All questions are asked here, because a dialog may only open right after the click on Accept. */
  async begin({ files }) {
    if (files.length === 1 && !/[\\/]/.test(files[0].name)) this._single = await this.pickSaveFile(files[0].name);
    else this._dir = await this.pickDirectory();
  }

  async _fileIn(dir, path) {
    const parts = safePath(path);
    const base = parts.pop();
    for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true });
    return dir.getFileHandle(base, { create: true });
  }

  async openFile(meta) {
    const file = this._single || await this._fileIn(this._dir, meta.name);
    const writable = await file.createWritable();
    const handle = { writable, writing: Promise.resolve(), gather: null };
    /* one write runs while the next piece fills up */
    handle.gather = new Gather(async (position, data) => {
      await handle.writing;
      handle.writing = writable.write({ type: 'write', position, data });
      handle.writing.catch(() => {});     // surfaces at the next await
    });
    this._open.add(handle);
    return handle;
  }

  async write(handle, offset, bytes) { await handle.gather.add(offset, bytes); }

  async closeFile(handle) {
    await handle.gather.flush();
    await handle.writing;
    await handle.writable.close();
    this._open.delete(handle);
    return { blob: null };
  }

  async finish() {}

  async abort() {
    for (const { writable } of this._open) {
      try { await writable.abort(); } catch { /* the browser discards the partial file by itself */ }
    }
    this._open.clear();
  }
}

/** Can this browser write straight to disk: one chosen 'file', or a chosen 'folder'? */
export function storageAvailable(kind = 'file') {
  return typeof globalThis[kind === 'folder' ? 'showDirectoryPicker' : 'showSaveFilePicker'] === 'function';
}
