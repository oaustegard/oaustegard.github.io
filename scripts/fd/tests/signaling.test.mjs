// Contract tests for scripts/fd/signaling.js — the ICE-gathering outcome
// signal and the restart-vs-reset race. No real RTCPeerConnection: these
// cover the module's own bookkeeping around the browser API, not WebRTC
// itself, which still needs the two-browser smoke test.
// Run: node --test scripts/fd/tests/signaling.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Signaling, gatherEnough, countCandidates, freshCandidates, parseCode, inviteTag } from '../signaling.js';

const SDP_2 = 'v=0\r\na=candidate:1 1 udp 2 10.0.0.1 1 typ host\r\na=candidate:2 1 udp 1 1.2.3.4 2 typ srflx\r\n';

/** Minimal RTCPeerConnection stand-in. `gather` controls how ICE resolves. */
function fakePC({ gather = 'complete', sdp = SDP_2 } = {}) {
  const listeners = {};
  const pc = {
    iceGatheringState: gather === 'immediate' ? 'complete' : 'gathering',
    localDescription: { sdp },
    closed: false,
    addEventListener: (e, cb) => { (listeners[e] || (listeners[e] = [])).push(cb); },
    removeEventListener: (e, cb) => {
      if (listeners[e]) listeners[e] = listeners[e].filter(x => x !== cb);
    },
    restartIce: () => {},
    createOffer: async () => ({ type: 'offer', sdp }),
    createAnswer: async () => ({ type: 'answer', sdp }),
    setLocalDescription: async () => {},
    setRemoteDescription: async () => {},
    close: () => { pc.closed = true; }
  };
  pc.emit = (e, ev) => { for (const cb of (listeners[e] || []).slice()) cb(ev); };
  /** Drive gathering to completion, as the browser would. */
  pc.finishGathering = () => {
    pc.iceGatheringState = 'complete';
    for (const cb of (listeners.icegatheringstatechange || [])) cb();
  };
  return pc;
}

function fakeDC() {
  const dc = { readyState: 'open', sent: [], send: (m) => dc.sent.push(m), close: () => {} };
  return dc;
}

/** A Signaling wired to fakes, with the gather timeout short enough to await. */
function harness({ isInviter = true, gather = 'complete' } = {}) {
  const s = new Signaling({ iceServers: [], gather: { cap: 20, settle: 5 }, pageUrl: () => 'https://x/fd' });
  const pc = fakePC({ gather });
  s.pc = pc;
  s.dc = fakeDC();
  s.isInviter = isInviter;
  s.wasConnected = true;
  const events = [];
  s.on('statechange', (d) => events.push(d.kind));
  return { s, pc, events };
}

const tick = () => new Promise(r => setTimeout(r, 0));

/* ---------- gathering outcome ---------- */

test('countCandidates counts candidate lines and tolerates junk', () => {
  assert.equal(countCandidates(SDP_2), 2);
  assert.equal(countCandidates('v=0\r\n'), 0);
  assert.equal(countCandidates(null), 0);
  assert.equal(countCandidates(undefined), 0);
});

const srflx = { candidate: { candidate: 'candidate:2 1 udp 1 1.2.3.4 2 typ srflx' } };
const host = { candidate: { candidate: 'candidate:1 1 udp 2 10.0.0.1 1 typ host' } };
const none = 'v=0\r\n';
const timed = async (p) => { const t = Date.now(); return [await p, Date.now() - t]; };

test('gathering stops soon after a public address, without waiting for complete', async () => {
  const pc = fakePC({ sdp: none });
  const p = timed(gatherEnough(pc, { cap: 2000, settle: 20 }));
  pc.emit('icecandidate', host);
  await new Promise((r) => setTimeout(r, 60));
  pc.emit('icecandidate', srflx);          // the host address alone did not end it
  const [how, ms] = await p;
  assert.equal(how, 'enough');
  assert.ok(ms >= 60 && ms < 1000, `took ${ms} ms`);
});

test('gathering ends on complete, on the cap, and on a local address when no public one is wanted', async () => {
  assert.equal(await gatherEnough(fakePC({ gather: 'immediate' })), 'complete');
  const pc = fakePC({ sdp: none });
  const p = gatherEnough(pc, { cap: 2000 });
  pc.finishGathering();
  assert.equal(await p, 'complete');
  assert.equal(await gatherEnough(fakePC({ sdp: none }), { cap: 20 }), 'timeout');
  const lan = fakePC({ sdp: none });
  const q = gatherEnough(lan, { cap: 2000, settle: 5, wantPublic: false });
  lan.emit('icecandidate', host);
  assert.equal(await q, 'enough');
});

/* ---------- codes ---------- */

const CODE = '2' + 'aB3_-'.repeat(20);

test('parseCode finds the code in a link, inside a message, and bare', () => {
  assert.deepEqual(parseCode(`https://austegard.com/fd?b=1#o=${CODE}`), { code: CODE, kind: 'invite', tag: null });
  assert.deepEqual(parseCode(`here you go: https://austegard.com/fd?b=1#a=${CODE}&i=abc12. Thanks`), { code: CODE, kind: 'reply', tag: 'abc12' });
  assert.deepEqual(parseCode(`#o=${CODE}&q=1`), { code: CODE, kind: 'invite', tag: null });
  assert.deepEqual(parseCode(`  ${CODE.slice(0, 50)}\n${CODE.slice(50)} `), { code: CODE, kind: null, tag: null });
  for (const junk of ['', null, 'hello', 'https://austegard.com/fd', '2short']) assert.equal(parseCode(junk), null);
});

test('a reply to another invite is refused and leaves this invite pending', async () => {
  const { s, pc } = harness();
  pc.signalingState = 'have-local-offer';
  s.inviteTag = inviteTag(CODE);
  let applied = 0;
  pc.setRemoteDescription = async () => { applied++; };
  await assert.rejects(s.applyAnswer(`#a=${CODE}&i=other`), /different invite/);
  assert.equal(applied, 0);
  assert.ok(s.awaitingReply);
});

/* ---------- waiting for a reply that travels by hand ---------- */

test('freshCandidates renumbers every address and changes nothing else', () => {
  const [a, b] = freshCandidates(SDP_2, 3);
  assert.equal(a, 'candidate:301 1 udp 2 10.0.0.1 1 typ host');
  assert.equal(b, 'candidate:302 1 udp 1 1.2.3.4 2 typ srflx');
  assert.notEqual(freshCandidates(SDP_2, 4)[0], a, 'another round gives another number');
});

/** A connection that has both descriptions and is not up yet. */
function pairing(state) {
  const { s, pc, events } = harness({ isInviter: false });
  s.wasConnected = false;
  const added = [];
  Object.assign(pc, { iceConnectionState: state, remoteDescription: { sdp: SDP_2 + 'a=mid:0\r\n' },
    addIceCandidate: async (c) => { added.push(c); } });
  return { s, pc, events, added };
}

test('a browser that gave up is handed the addresses again until the patience runs out', () => {
  const { s, pc, events, added } = pairing('disconnected');
  s._keepTrying(pc, 60000);
  s._tryAgain();
  s._tryAgain();
  assert.equal(added.length, 4);
  assert.equal(new Set(added.map((c) => c.candidate)).size, 4, 'never the same line twice');
  assert.ok(added.every((c) => c.sdpMid === '0'));
  s._retry.until = 0;
  s._tryAgain();
  assert.equal(added.length, 4);
  assert.deepEqual(events, ['retrying', 'retrying', 'failed']);
  assert.equal(s._retry, null);
});

test('no new round while the browser is still checking, after connecting, or after a reset', () => {
  const { s, pc, added } = pairing('checking');
  s._keepTrying(pc, 60000);
  s._tryAgain();
  pc.iceConnectionState = 'failed';
  s.wasConnected = true;
  s._tryAgain();
  s.wasConnected = false;
  s.resetPeer();
  s._tryAgain();
  assert.equal(added.length, 0);
  assert.equal(s._retry, null, 'resetPeer stops the timer');
});

/* ---------- restart happy path ---------- */

test('inviter restart ships an ICE_RESTART_OFFER over the channel', async () => {
  const { s, events } = harness();
  await s.tryIceRestart();
  const sent = s.dc.sent.map(JSON.parse);
  assert.deepEqual(sent.map(m => m.type), ['ICE_RESTART_OFFER']);
  assert.ok(events.includes('reconnecting'));
  s._cancelDeadTimer();
});

test('answerer nudges rather than offering, avoiding glare', async () => {
  const { s } = harness({ isInviter: false });
  await s.tryIceRestart();
  assert.deepEqual(s.dc.sent.map(m => JSON.parse(m).type), ['ICE_NUDGE']);
  s._cancelDeadTimer();
});

/* ---------- the race ----------
   resetPeer() alone is nearly harmless: the post-await send throws on a null
   channel and _connectionDead() early-returns because wasConnected is false.
   The case that bites is a re-pair — resetPeer() followed by a NEW connection,
   which is exactly what reconnectAsInviter() does. Code reading `this.pc`
   after the await then picks up the FRESH pairing and posts its SDP onto the
   fresh channel as a restart offer. */

/** Simulate the app taking the re-pair path: reset, then a new pc + open dc. */
function repair(s) {
  s.resetPeer();
  s.pc = fakePC({ sdp: 'v=0\r\na=candidate:99 1 udp 1 9.9.9.9 9 typ host\r\n' });
  s.dc = fakeDC();
  return s.dc;
}

test('a restart abandoned by a re-pair does not post onto the fresh connection', async () => {
  const { s, events } = harness({ gather: 'never' });

  const restart = s.tryIceRestart();
  await tick();
  const freshDc = repair(s);   // the user took the fresh-invite path mid-gather
  await restart;

  assert.deepEqual(freshDc.sent, [], 'the new pairing is left alone');
  assert.ok(!events.includes('dead'), 'a deliberate re-pair is not reported as a failure');
});

test('a restart ANSWER abandoned by a re-pair does not post onto the fresh connection', async () => {
  const { s, events } = harness({ isInviter: false, gather: 'never' });

  const handled = s._handleIceRestartMsg({ type: 'ICE_RESTART_OFFER', sdp: SDP_2 });
  await tick();
  const freshDc = repair(s);
  await handled;

  assert.deepEqual(freshDc.sent, []);
  assert.ok(!events.includes('dead'));
});

test('a genuine restart failure still declares the connection dead', async () => {
  const { s, events } = harness();
  s.pc.createOffer = async () => { throw new Error('InvalidStateError'); };

  await s.tryIceRestart();
  assert.ok(events.includes('dead'), 'the reset guard does not swallow real failures');
});
