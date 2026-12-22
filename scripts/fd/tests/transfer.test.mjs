// Contract tests for scripts/fd/transfer.js (protocol v3, see ../PROTOCOL.md).
// Run: node --test scripts/fd/tests/transfer.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MockChannel, RecordingSink, makeFile, pseudoBytes, until, connect, orStall } from './harness.mjs';
import { Sender, Receiver, chunkCount } from '../transfer.js';

const MB = 1024 * 1024;
const CHUNK = 128 * 1024;
const pair = (opts) => connect({ Sender, Receiver, ...opts });
const status = async (promise, ms) => { const r = await orStall(promise, ms); return r.status || r; };

test('chunkCount: rounds up, and an empty file has none', () => {
  assert.deepEqual([0, 1, 100, 101].map((n) => chunkCount(n, 100)), [0, 1, 1, 2]);
});

test('a file of several chunks arrives unchanged, with rising progress', async () => {
  const bytes = pseudoBytes(3 * MB + 777, 3);
  const { sender, sink, events } = pair();
  const seen = [];
  sender.on('progress', (p) => seen.push(p.bytes));
  assert.equal(await status(sender.send([makeFile(bytes, 'pic.bin')])), 'done');
  assert.deepEqual(sink.bytesFor(0), bytes);
  assert.ok(sink.finished);
  assert.equal(seen.at(-1), bytes.length);
  assert.ok(seen.length > 2 && seen.every((b, i) => i === 0 || b >= seen[i - 1]), 'progress never goes back');
  assert.equal(events.at(-1)[0], 'done');
});

test('the offer goes out before the file is read', async () => {
  const { sender, offers } = pair({ accept: false });
  const file = makeFile(pseudoBytes(MB), 'big.bin');
  let reads = 0;
  file.slice = () => { reads++; throw new Error('not yet'); };
  sender.send([file]);
  await until(() => offers.length);
  assert.equal(reads, 0);
  assert.equal(offers[0].offer.totalSize, MB);
});

test('several sends over one connection, in both directions', async () => {
  const [a, b] = MockChannel.pair();
  const ends = [a, b].map((c) => ({ s: new Sender(c), r: new Receiver(c), sinks: [] }));
  /* one channel object serves a Sender and a Receiver in the app, so give the mock two listeners */
  for (const [i, c] of [a, b].entries()) c.onMessage((d) => { ends[i].s._onData(d); ends[i].r._onData(d); });
  for (const e of ends) e.r.onOffer((_o, yes) => { const k = new RecordingSink(); e.sinks.push(k); yes(k); });
  for (let n = 1; n <= 3; n++) {
    assert.equal(await status(ends[0].s.send([makeFile(pseudoBytes(300000, n), 'a' + n)])), 'done', `send ${n}`);
    assert.equal(await status(ends[1].s.send([makeFile(pseudoBytes(200000, n + 9), 'b' + n)])), 'done', `reply ${n}`);
  }
  assert.deepEqual(ends[1].sinks[2].bytesFor(0), pseudoBytes(300000, 3));
  assert.deepEqual(ends[0].sinks[2].bytesFor(0), pseudoBytes(200000, 12));
});

test('the same file can be sent twice', async () => {
  const { sender, offers } = pair();
  const file = makeFile(pseudoBytes(1000), 'same.bin');
  assert.equal(await status(sender.send([file])), 'done');
  assert.equal(await status(sender.send([file])), 'done');
  assert.equal(offers.length, 2);
});

test('a folder of 700 files, some empty, keeps every path and byte', async () => {
  const files = Array.from({ length: 700 }, (_, i) => ({
    file: makeFile(pseudoBytes(i % 7 ? 500 + i : 0, i + 1), 'x'), path: `trip/day ${i % 5}/photo number ${i}.jpg`,
  }));
  const { sender, sink, chanS } = pair();
  assert.equal(await status(sender.send(files), 8000), 'done');
  assert.equal(sink.files.size, 700);
  for (const i of [0, 1, 255, 256, 257, 699]) {
    assert.equal(sink.files.get(i).meta.name, files[i].path);
    assert.deepEqual(sink.bytesFor(i), pseudoBytes(i % 7 ? 500 + i : 0, i + 1), `file ${i}`);
  }
  assert.ok(chanS.sent.filter((m) => typeof m === 'string').every((m) => m.length < 65536), 'no control message outgrows the channel');
});

test('only empty files', async () => {
  const { sender, sink } = pair();
  assert.equal(await status(sender.send([makeFile(new Uint8Array(0), 'a'), makeFile(new Uint8Array(0), 'b')])), 'done');
  assert.equal(sink.files.size, 2);
});

test('no message is larger than the channel allows', async () => {
  const { sender, sink, chanS } = pair();
  chanS.maxMessageSize = 16384;
  const bytes = pseudoBytes(200000);
  assert.equal(await status(sender.send([makeFile(bytes, 'a')])), 'done');
  assert.ok(chanS.sent.every((m) => (m.byteLength || 0) <= 16384));
  assert.deepEqual(sink.bytesFor(0), bytes);
});

test('a damaged chunk is sent again', async () => {
  const bytes = pseudoBytes(5 * CHUNK, 5);
  const { sender, sink, chanR } = pair();
  let hit = false;
  chanR.tap = (frame) => {
    if (hit || typeof frame === 'string' || new DataView(frame).getUint32(4, true) !== 2) return undefined;
    hit = true;
    const bad = new Uint8Array(frame.slice(0));
    bad[100] ^= 1;
    return bad.buffer;
  };
  assert.equal(await status(sender.send([makeFile(bytes, 'a')])), 'done');
  assert.ok(hit);
  assert.deepEqual(sink.bytesFor(0), bytes);
});

test('data that always arrives damaged ends the transfer on both sides', async () => {
  const { sender, chanR, names, sink } = pair();
  chanR.tap = (frame) => {
    if (typeof frame === 'string') return undefined;
    const bad = new Uint8Array(frame.slice(0));
    bad[100] ^= 1;
    return bad.buffer;
  };
  const r = await orStall(sender.send([makeFile(pseudoBytes(CHUNK), 'a')]));
  assert.equal(r.status, 'failed');
  assert.match(r.reason, /damaged/);
  assert.ok(names().includes('failed') && sink.aborted);
});

test('a full buffer pauses the sender until it drains', async () => {
  const { sender, chanS } = pair();
  chanS.manualDrain = true;
  const sending = sender.send([makeFile(pseudoBytes(12 * MB), 'a')]);
  await until(() => chanS.bufferedAmount >= 4 * MB);
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(chanS.bufferedAmount < 4 * MB + 2 * CHUNK, `queued ${chanS.bufferedAmount}`);
  const pump = setInterval(() => chanS.drain(), 1);
  assert.equal(await status(sending), 'done');
  clearInterval(pump);
});

test('a slow disk holds the sender back instead of filling memory', async () => {
  const sink = new RecordingSink();
  let open;
  const gate = new Promise((r) => { open = r; });
  const write = sink.write.bind(sink);
  sink.write = async (...args) => { await gate; return write(...args); };
  const { sender, chanS } = pair({ sink });
  const sending = sender.send([makeFile(pseudoBytes(40 * MB), 'a')]);
  const sentBytes = () => chanS.chunksSent().length * CHUNK;
  await until(() => sentBytes() > 0);
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(sentBytes() <= MB, `sent ${sentBytes() / MB} MB with nothing stored`);
  open();
  assert.equal(await status(sending, 5000), 'done');
});

/** Send `size` bytes over a link and report how much was on its way: before the first ACK, and at most. */
async function onTheWay(size, link) {
  const { sender, chanS, chanR } = pair();
  chanS.link = link;
  chanR.link = { latency: link.latency };
  let sent = 0, acked = 0, first = null, peak = 0;
  chanS.tap = (data) => {
    const msg = JSON.parse(data);
    if (msg.type === 'ACK') { first ??= sent; acked = msg.bytes; }
  };
  const send = chanS.send.bind(chanS);
  chanS.send = (data) => {
    send(data);
    if (typeof data === 'string') return;
    sent += CHUNK;
    peak = Math.max(peak, sent - acked);
  };
  assert.equal(await status(sender.send([makeFile(pseudoBytes(size), 'a')]), 10000), 'done');
  return { first, peak };
}

test('a new connection starts with a small burst and opens up on a long, fast link', async () => {
  const { first, peak } = await onTheWay(24 * MB, { latency: 20 });
  assert.ok(first <= MB / 4, `${first} bytes before the first ACK`);
  assert.ok(peak >= MB, `at most ${peak} bytes on their way`);
});

test('a slow link is not flooded', async () => {
  const { peak } = await onTheWay(6 * MB, { latency: 10, rate: 8000 });    // carries 160 KB per round trip
  assert.ok(peak <= MB / 2, `${peak} bytes on their way`);
});

for (const manualDrain of [false, true]) {
  test(`a connection lost ${manualDrain ? 'while the buffer is full' : 'mid-file'} resumes from the first missing chunk`, async () => {
    const bytes = pseudoBytes(12 * MB, 9);
    const { sender, sink, chanS, offers, reconnect } = pair();
    chanS.manualDrain = manualDrain;
    const sending = sender.send([makeFile(pseudoBytes(5), 'first'), makeFile(bytes, 'big')]);
    await until(() => chanS.chunksSent().length > 10);
    if (manualDrain) await until(() => chanS.bufferedAmount >= 4 * MB);
    chanS.close();
    await new Promise((r) => setTimeout(r, 20));
    const stored = sink.files.get(1).writes.length;
    const [s2] = reconnect();
    assert.equal(await status(sending), 'done');
    assert.deepEqual(sink.bytesFor(1), bytes);
    assert.equal(offers.length, 1, 'the person is not asked again');
    assert.ok(stored > 0);
    assert.deepEqual(s2.chunksSent()[0], { fid: 1, index: stored });
    assert.equal(sink.files.get(1).writes.length, 96, 'every chunk is stored once');
  });
}

test('losing the connection before the answer keeps the offer valid', async () => {
  const { sender, sink, chanS, offers, reconnect } = pair({ accept: false });
  const sending = sender.send([makeFile(pseudoBytes(1000), 'a')]);
  await until(() => offers.length);
  chanS.close();
  reconnect();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(offers.length, 1, 'not shown twice');
  offers[0].yes(sink);
  assert.equal(await status(sending), 'done');
});

test('losing only the last DONE does not repeat the transfer', async () => {
  const { sender, chanS, sink, offers, reconnect } = pair();
  chanS.tap = (m) => (typeof m === 'string' && m.includes('"DONE"') ? null : undefined);
  const sending = sender.send([makeFile(pseudoBytes(1000), 'a')]);
  await until(() => sink.finished);
  chanS.close();
  const [s2] = reconnect();
  assert.equal(await status(sending), 'done');
  assert.equal(offers.length, 1);
  assert.equal(s2.chunksSent().length, 0);
});

test('a receiver that lost its state is asked again and gets everything', async () => {
  const bytes = pseudoBytes(3 * MB, 4);
  const { sender, chanS } = pair();
  const sending = sender.send([makeFile(bytes, 'a')]);
  await until(() => chanS.chunksSent().length > 4);
  chanS.close();
  const [s2, r2] = MockChannel.pair();
  const reloaded = new Receiver(r2), sink = new RecordingSink();
  reloaded.onOffer((_o, yes) => yes(sink));
  sender.resume(s2);
  assert.equal(await status(sending), 'done');
  assert.deepEqual(sink.bytesFor(0), bytes);
});

test('a sender that starts over with other files replaces the unfinished transfer', async () => {
  const { sender, receiver, chanS, sink, names } = pair();
  sender.send([makeFile(pseudoBytes(3 * MB), 'old')]);
  await until(() => chanS.chunksSent().length > 4);
  chanS.close();
  const [s2, r2] = MockChannel.pair(), fresh = new RecordingSink();
  receiver.onOffer((_o, yes) => yes(fresh));
  receiver.resume(r2);
  assert.equal(await status(new Sender(s2).send([makeFile(pseudoBytes(1000, 2), 'new')])), 'done');
  assert.ok(sink.aborted && names().includes('failed'));
  assert.deepEqual(fresh.bytesFor(0), pseudoBytes(1000, 2));
});

test('declining, and closing the save dialog, both tell the sender', async () => {
  const one = pair({ accept: false });
  const sending = one.sender.send([makeFile(pseudoBytes(10), 'a')]);
  await until(() => one.offers.length);
  one.offers[0].no();
  assert.equal(await status(sending), 'declined');

  const sink = new RecordingSink();
  sink.begin = async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }); };
  const two = pair({ sink });
  assert.equal(await status(two.sender.send([makeFile(pseudoBytes(10), 'a')])), 'declined');
  assert.deepEqual(two.names(), ['failed']);
});

test('a full disk and an unreadable file end the transfer on both sides with the reason', async () => {
  const sink = new RecordingSink();
  sink.write = async () => { throw new Error('disk full'); };
  const one = pair({ sink });
  const r1 = await orStall(one.sender.send([makeFile(pseudoBytes(MB), 'a')]));
  assert.equal(r1.status, 'failed');
  assert.match(r1.reason, /disk full/);
  assert.ok(sink.aborted);

  const gone = makeFile(pseudoBytes(MB), 'gone.txt');
  gone.slice = () => ({ arrayBuffer: async () => { throw new Error('NotFoundError'); } });
  const two = pair();
  const r2 = await orStall(two.sender.send([gone]));
  assert.equal(r2.status, 'failed');
  assert.match(r2.reason, /gone\.txt/);
  await until(() => two.names().includes('failed'));
  assert.ok(two.sink.aborted);
});

test('cancelling before the answer takes the offer off the screen', async () => {
  const { sender, offers, names } = pair({ accept: false });
  const sending = sender.send([makeFile(pseudoBytes(10), 'a')]);
  await until(() => offers.length);
  sender.cancel();
  assert.equal(await status(sending), 'failed');
  await until(() => names().includes('withdrawn'));
});

test('an offer from a page with protocol v2 is declined and reported', async () => {
  const [old, chan] = MockChannel.pair();
  const receiver = new Receiver(chan);
  let v = null;
  receiver.on('outdated', (e) => { v = e.v; });
  receiver.onOffer(() => assert.fail('must not be shown'));
  old.send(JSON.stringify({ type: 'COLLECTION_OFFER', v: 2, id: 'x', files: [] }));
  await until(() => v === 2);
  assert.equal(chan.controlSent()[0].type, 'COLLECTION_DECLINE');
});
