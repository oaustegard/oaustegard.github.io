// Tests for scripts/fd/meeting.js without a browser: who makes the offer, what the lobby gets to see, and what
// happens when messages or the lobby go missing. tests/fd.spec.js runs the same module over real connections.
// Run: node --test scripts/fd/tests/meeting.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Meeting, newSecret, parseMeeting, roomAndKey } from '../meeting.js';

const pause = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

/** The relay of workers/rally-lobby, in memory. Sockets are created through newSocket(). */
function relay() {
  const room = new Map();
  let count = 0;
  const lobby = { room, wire: [], up: true };
  lobby.newSocket = () => {
    const id = String(++count).padStart(3, '0');
    const ws = {
      send(data) {
        if (!room.has(id)) return;
        if (data === '{"t":"ping"}') { ws.onmessage({ data: '{"t":"pong"}' }); return; }
        lobby.wire.push(data);
        const msg = JSON.parse(data);
        for (const [other, to] of room) if (other !== id && (!msg.to || msg.to === other)) queueMicrotask(() => to.onmessage({ data: JSON.stringify({ ...msg, from: id }) }));
      },
      close() { if (!room.delete(id)) return; for (const other of room.values()) other.onmessage({ data: JSON.stringify({ t: 'leave', id }) }); },
    };
    setTimeout(() => {
      if (!lobby.up) { ws.onclose(); return; }
      ws.onmessage({ data: JSON.stringify({ t: 'hello', id, peers: [...room.keys()].map((other) => ({ id: other })) }) });
      room.set(id, ws);
    });
    return ws;
  };
  return lobby;
}

/** Stands in for Signaling: "connects" as soon as the answer has arrived. */
function fakeSignaling(log = []) {
  const cbs = [];
  const s = {
    isUp: false, log,
    on: (event, cb) => { cbs.push(cb); },
    say: (kind) => { for (const cb of cbs) cb({ kind }); },
    async startOffer(send) { s.isUp = false; log.push('offers'); send({ k: 'offer', sdp: 'my address' }); },
    async takeOffer(sdp, send) { s.isUp = false; log.push('answers'); send({ k: 'answer', sdp: 'my address too' }); s.connect(); },
    async takeAnswer() { s.connect(); },
    takeAddress() {},
    connect() { s.isUp = true; s.say('connected'); },
    declareDead() { s.isUp = false; s.say('dead'); },
    probe: async () => true,
  };
  return s;
}

function page(lobby, opts = {}) {
  const signaling = fakeSignaling();
  const meeting = new Meeting(signaling, { newSocket: lobby.newSocket, ...opts });
  const said = [];
  for (const event of ['alone', 'pairing', 'blocked', 'busy', 'offline']) meeting.on(event, () => said.push(event));
  return { meeting, signaling, said };
}

test('a link holds a secret that parseMeeting finds, and nothing else passes for one', () => {
  const secret = newSecret();
  assert.match(secret, /^[\w-]{22}$/);
  assert.equal(parseMeeting('Look: https://austegard.com/fd?b=x#r=' + secret + ' ok?'), secret);
  assert.equal(parseMeeting('#r=' + secret + 'x'), null);
  assert.equal(parseMeeting('#r=short'), null);
  assert.equal(parseMeeting('#o=' + secret), null);
});

test('both pages work out the same room, in a form the lobby accepts', async () => {
  const secret = newSecret();
  const { room } = await roomAndKey(secret);
  assert.match(room, /^[A-Z0-9]{8}$/);
  assert.equal((await roomAndKey(secret)).room, room);
  assert.notEqual((await roomAndKey(newSecret())).room, room);
});

test('two pages connect with one offer, whoever came first, and the lobby reads nothing', async () => {
  const lobby = relay(), secret = newSecret(), a = page(lobby), b = page(lobby);
  assert.equal(await a.meeting.join(secret), true);
  await pause();
  assert.deepEqual(a.said, ['alone']);
  await b.meeting.join(secret);
  await pause();
  assert.ok(a.signaling.isUp && b.signaling.isUp);
  assert.deepEqual([...a.signaling.log, ...b.signaling.log].sort(), ['answers', 'offers']);
  for (const word of ['address', 'here', secret]) assert.ok(!lobby.wire.join().includes(word), word);
  a.meeting.leave(); b.meeting.leave();
});

test('messages that were not sealed with the key of the link are ignored', async () => {
  const lobby = relay(), a = page(lobby), stranger = page(lobby);
  await a.meeting.join(newSecret());
  await stranger.meeting.join(newSecret());          /* the relay here has one room for all */
  await pause();
  assert.deepEqual([a.signaling.log, stranger.signaling.log], [[], []]);
  a.meeting.leave(); stranger.meeting.leave();
});

test('when one side says that the connection is gone, both make a new one', async () => {
  const lobby = relay(), secret = newSecret(), a = page(lobby), b = page(lobby);
  await a.meeting.join(secret);
  await b.meeting.join(secret);
  await pause();
  for (const p of [a, b]) p.signaling.log.length = 0;
  b.signaling.declareDead();                           /* a still believes in the old one */
  await pause();
  assert.ok(a.signaling.isUp && b.signaling.isUp);
  assert.deepEqual([...a.signaling.log, ...b.signaling.log].sort(), ['answers', 'offers']);
  a.meeting.leave(); b.meeting.leave();
});

test('a new lobby connection alone does not disturb a working direct one', async () => {
  const lobby = relay(), secret = newSecret(), a = page(lobby), b = page(lobby);
  await a.meeting.join(secret);
  await b.meeting.join(secret);
  await pause();
  for (const p of [a, b]) p.signaling.log.length = 0;
  a.meeting._lost('test');
  await pause(700);
  assert.ok(a.meeting.id, 'back in the room');
  assert.deepEqual([a.signaling.log, b.signaling.log], [[], []]);
  a.meeting.leave(); b.meeting.leave();
});

test('a third page is told to wait, and connects when one of the two has gone', async () => {
  const lobby = relay(), secret = newSecret(), [a, b, c] = [page(lobby), page(lobby), page(lobby)];
  for (const p of [a, b, c]) { await p.meeting.join(secret); await pause(); }
  assert.equal(c.said.at(-1), 'busy');
  assert.equal(c.signaling.isUp, false);
  b.meeting.leave();
  a.signaling.declareDead();
  await pause();
  assert.ok(a.signaling.isUp && c.signaling.isUp);
  a.meeting.leave(); c.meeting.leave();
});

test('join reports a lobby that cannot be reached, and goes on trying', async () => {
  const lobby = relay(), a = page(lobby);
  lobby.up = false;
  assert.equal(await a.meeting.join(newSecret()), false);
  lobby.up = true;
  await pause(700);
  assert.ok(a.meeting.id);
  a.meeting.leave();
});
