// Tests for scripts/fd/meeting.js without a browser: who makes the offer, what the lobby gets to see, and what
// happens when messages or the lobby go missing. tests/fd.spec.js runs the same module over real connections.
// Run: node --test scripts/fd/tests/meeting.test.mjs

import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Meeting, newSecret, parseMeeting, roomAndKey } from '../meeting.js';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Wait until the pages have nothing more to say to each other, however busy the machine is. */
let traffic = 0;
async function calm() {
  for (let quiet = 0, seen = -1; quiet < 6; await pause(15)) {
    quiet = traffic === seen ? quiet + 1 : 0;
    seen = traffic;
  }
}

/** The relay of workers/rally-lobby, in memory. Sockets are created through newSocket(). */
function relay() {
  const room = new Map();
  let count = 0;
  const lobby = { room, wire: [], up: true, full: false };
  lobby.newSocket = () => {
    const id = String(++count).padStart(3, '0');
    const ws = {
      send(data) {
        traffic++;
        if (!room.has(id)) return;
        if (data === '{"t":"ping"}') { ws.onmessage({ data: '{"t":"pong"}' }); return; }
        lobby.wire.push(data);
        const msg = JSON.parse(data);
        for (const [other, to] of room) if (other !== id && (!msg.to || msg.to === other)) queueMicrotask(() => to.onmessage({ data: JSON.stringify({ ...msg, from: id }) }));
      },
      close() { if (!room.delete(id)) return; for (const other of room.values()) other.onmessage({ data: JSON.stringify({ t: 'leave', id }) }); },
    };
    setTimeout(() => {
      traffic++;
      if (!lobby.up) { ws.onclose(); return; }
      if (lobby.full) { ws.onmessage({ data: '{"t":"full"}' }); ws.onclose(); return; }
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

/* a page keeps trying until it leaves, so a test that failed half way would never end */
const pages = [];
afterEach(() => { for (const meeting of pages.splice(0)) meeting.leave(); });

function page(lobby, opts = {}) {
  const signaling = fakeSignaling();
  const meeting = new Meeting(signaling, { newSocket: lobby.newSocket, ...opts });
  pages.push(meeting);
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
  await calm();
  assert.deepEqual(a.said, ['alone']);
  await b.meeting.join(secret);
  await calm();
  assert.ok(a.signaling.isUp && b.signaling.isUp);
  assert.deepEqual([...a.signaling.log, ...b.signaling.log].sort(), ['answers', 'offers']);
  for (const word of ['address', 'here', secret]) assert.ok(!lobby.wire.join().includes(word), word);
});

test('messages that were not sealed with the key of the link are ignored', async () => {
  const lobby = relay(), a = page(lobby), stranger = page(lobby);
  await a.meeting.join(newSecret());
  await stranger.meeting.join(newSecret());          /* the relay here has one room for all */
  await calm();
  assert.deepEqual([a.signaling.log, stranger.signaling.log], [[], []]);
});

test('when one side says that the connection is gone, both make a new one', async () => {
  const lobby = relay(), secret = newSecret(), a = page(lobby), b = page(lobby);
  await a.meeting.join(secret);
  await b.meeting.join(secret);
  await calm();
  for (const p of [a, b]) p.signaling.log.length = 0;
  b.signaling.declareDead();                           /* a still believes in the old one */
  await calm();
  assert.ok(a.signaling.isUp && b.signaling.isUp);
  assert.deepEqual([...a.signaling.log, ...b.signaling.log].sort(), ['answers', 'offers']);
});

test('a new lobby connection alone does not disturb a working direct one', async () => {
  const lobby = relay(), secret = newSecret(), a = page(lobby), b = page(lobby);
  await a.meeting.join(secret);
  await b.meeting.join(secret);
  await calm();
  for (const p of [a, b]) p.signaling.log.length = 0;
  a.meeting._lost('test');
  await pause(700);
  assert.ok(a.meeting.id, 'back in the room');
  assert.deepEqual([a.signaling.log, b.signaling.log], [[], []]);
});

test('a third page is told to wait, and connects when one of the two has gone', async () => {
  const lobby = relay(), secret = newSecret(), [a, b, c] = [page(lobby), page(lobby), page(lobby)];
  for (const p of [a, b, c]) { await p.meeting.join(secret); await calm(); }
  assert.equal(c.said.at(-1), 'busy');
  assert.equal(c.signaling.isUp, false);
  b.meeting.leave();
  a.signaling.declareDead();
  await calm();
  assert.ok(a.signaling.isUp && c.signaling.isUp);
});

test('after a loss in the middle of a transfer, the place is kept for the same device', async () => {
  const lobby = relay(), secret = newSecret();
  const a = page(lobby, { transferring: () => true }), b = page(lobby, { device: 'phone' }), c = page(lobby, { device: 'someone else' });
  for (const p of [a, b, c]) { await p.meeting.join(secret); await calm(); }
  b.meeting.leave();
  a.signaling.declareDead();
  await calm();
  assert.equal(c.signaling.isUp, false);
  assert.equal(c.said.at(-1), 'busy');
  const reloaded = page(lobby, { device: 'phone' });
  await reloaded.meeting.join(secret);
  await calm();
  assert.ok(a.signaling.isUp && reloaded.signaling.isUp);
  assert.equal(a.meeting.partner.device, 'phone');
  /* the two that waited may have found each other first. A real connection then closes at both ends */
  if (c.signaling.isUp) { c.signaling.declareDead(); await calm(); }
  assert.ok(a.signaling.isUp && reloaded.signaling.isUp);
  /* the phone does not come back: in the end the other one gets the place */
  reloaded.meeting.leave();
  a.signaling.declareDead();
  await calm();
  assert.equal(c.signaling.isUp, false);
  a.meeting.lostAt -= 121000;
  c.meeting._say();
  await calm();
  assert.ok(a.signaling.isUp && c.signaling.isUp);
});

test('a page that waits for the rest of a transfer comes before another one that is already connected', async () => {
  const lobby = relay(), secret = newSecret();
  const phone = page(lobby, { device: 'phone' }), c = page(lobby, { device: 'someone else' });
  for (const p of [phone, c]) await p.meeting.join(secret);
  await calm();
  assert.equal(phone.meeting.partner.device, 'someone else');
  const a = page(lobby, { transferring: () => true });
  a.meeting.partner = { id: null, who: 'the page before its reload', device: 'phone' };
  const { join } = a.meeting;
  a.meeting.leave = () => {};                          /* join() starts with it, and it would forget the partner */
  await join.call(a.meeting, secret);
  delete a.meeting.leave;
  a.meeting._say();
  await calm();
  assert.ok(a.signaling.isUp && phone.signaling.isUp);
  assert.equal(phone.meeting.partner.who, a.meeting.who);
});

test('a phone that comes back under a new id while an offer to the old one is being made', async () => {
  const lobby = relay(), secret = newSecret(), phone = page(lobby), laptop = page(lobby);
  const { startOffer } = laptop.signaling;
  laptop.signaling.startOffer = (send) => startOffer((m) => setTimeout(send, 60, m));
  await phone.meeting.join(secret);
  await calm();
  await laptop.meeting.join(secret);
  while (!laptop.meeting.attempt) await pause(1);
  phone.meeting._connect();
  await calm();
  assert.ok(phone.signaling.isUp && laptop.signaling.isUp);
  assert.deepEqual([phone.signaling.log, laptop.signaling.log], [['offers'], ['offers', 'answers']]);
  for (const data of lobby.wire) assert.notEqual(JSON.parse(data).to, null);
});

test('when one page gives up on an attempt, the other one does not sit it out', async () => {
  for (const quitter of [0, 1]) {
    const lobby = relay(), secret = newSecret(), both = [page(lobby), page(lobby)];
    for (const p of both) { p.connect = p.signaling.connect; p.signaling.connect = () => {}; }     /* nothing comes up */
    for (const p of both) await p.meeting.join(secret);
    await calm();
    assert.ok(both.every((p) => p.meeting.attempt));
    for (const p of both) p.signaling.connect = p.connect;
    both[quitter].meeting._endAttempt();
    both[quitter].meeting._say();
    await calm();
    assert.ok(both.every((p) => p.signaling.isUp), 'quitter ' + quitter);
  }
});

test('failed attempts with one page do not count against the next one', async () => {
  const lobby = relay(), secret = newSecret(), a = page(lobby), b = page(lobby);
  await a.meeting.join(secret);
  a.meeting.partner = { id: '999', who: 'gone', device: 'gone' };
  a.meeting.failures = 5;
  await b.meeting.join(secret);
  await calm();
  assert.ok(!a.said.includes('blocked'), a.said.join());
});

test('a full room is not reported as a missing internet connection', async () => {
  const lobby = relay(), a = page(lobby);
  lobby.full = true;
  assert.equal(await a.meeting.join(newSecret()), true);
  for (let i = 0; i < 3; i++) { a.meeting._connect(); await calm(); }
  assert.deepEqual([...new Set(a.said)], ['busy']);
});

test('join reports a lobby that cannot be reached, and goes on trying', async () => {
  const lobby = relay(), a = page(lobby);
  lobby.up = false;
  assert.equal(await a.meeting.join(newSecret()), false);
  lobby.up = true;
  await pause(700);
  assert.ok(a.meeting.id);
});
