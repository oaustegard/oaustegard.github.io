// Rules tests for games/mahjong/rules.js, american.js and the bots. Run: node tests/mahjong-rules.mjs [hands]
// ONLY=us runs just the tests whose name contains that text.
import assert from 'node:assert/strict';
import { Hand, Match, scoreHand, shanten, countsOf, kindOf, decompositions, isThirteenOrphans, sortIds, TW_BASE, TW_PER_TAI } from '../games/mahjong/rules.js';
import { botTurn, botClaim, botAnswer, readyKinds } from '../games/mahjong/ai.js';
import { CARD, HANDS, TARGETS, JOKER, FLOWER, scoreUS, exposures, fitting } from '../games/mahjong/american.js';

let failed = 0;
function test(name, fn) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return;
  try { fn(); console.log('ok  ', name); }
  catch (e) { failed++; console.log('FAIL', name, '\n    ', e.stack.split('\n').slice(0, 3).join('\n     ')); }
}

// "123m 456p 77z" style: digits then suit letter; z = honours 1-7 (E S W N Rd Gd Wd).
function K(s) {
  const out = [];
  for (const grp of s.trim().split(/\s+/)) {
    const suit = grp[grp.length - 1];
    for (const ch of grp.slice(0, -1)) {
      const n = +ch;
      out.push(suit === 'z' ? 26 + n : 'mps'.indexOf(suit) * 9 + n - 1);
    }
  }
  return out;
}
const names = r => r.items.map(i => i.zh).sort();
const P = (concealed, extra = {}) => ({ concealed: K(concealed), melds: [], flowers: [], seatWind: 1, prevailing: 0, ...extra });

test('tile kinds: 34 kinds × 4 plus 8 bonus', () => {
  const c = new Array(42).fill(0);
  for (let id = 0; id < 144; id++) c[kindOf(id)]++;
  assert.deepEqual(c.slice(0, 34), new Array(34).fill(4));
  assert.deepEqual(c.slice(34), new Array(8).fill(1));
});

test('shanten: complete = -1, ready = 0, thirteen orphans counted', () => {
  assert.equal(shanten(countsOf(K('123m 456m 789p 234s 55s')), 0), -1);
  assert.equal(shanten(countsOf(K('123m 456m 789p 234s 5s')), 0), 0);
  assert.equal(shanten(countsOf(K('19m 19p 19s 1234567z')), 0), 0);
  assert.equal(shanten(countsOf(K('19m 19p 19s 12345677z')), 0), -1);
  assert.equal(shanten(countsOf(K('159m 159p 159s 1357z')), 0) >= 3, true);
});

test('ready kinds: 2345m waits on 2m and 5m (shape 2345 + pair elsewhere)', () => {
  const ids = K('2345m 678p 999s 123s').map(k => k * 4);
  assert.deepEqual(readyKinds(ids, []), K('25m'));
});

test('all chows, concealed, no flowers, won on a discard = 3 faan', () => {
  const r = scoreHand(P('123m 456m 789p 234s 55s'), { winKind: K('5s')[0], selfDrawn: false });
  assert.deepEqual(names(r), ['平糊', '無花', '門前清'].sort());
  assert.equal(r.faan, 3);
});

test('a chicken hand with an open chow and a flower scores 0', () => {
  const r = scoreHand(P('456m 789p 234s 55s', { melds: [{ type: 'chow', kind: K('1p')[0] }], flowers: [36] }),
    { winKind: K('5s')[0], selfDrawn: false });
  assert.equal(r.faan, 1, 'only 平糊 (open all chows still counts)');
  const r2 = scoreHand(P('456m 789p 222s 55s', { melds: [{ type: 'chow', kind: K('1p')[0] }], flowers: [36] }),
    { winKind: K('5s')[0], selfDrawn: false });
  assert.equal(r2.faan, 0);
});

test('111222333m reads as three pungs or three chows, whichever scores more', () => {
  const r = scoreHand(P('111222333m 789m 55m'), { winKind: K('5m')[0], selfDrawn: true });
  assert.ok(names(r).includes('清一色'));
  // chows reading: 平糊 + 清一色 + 門前清 + 自摸 + 無花 = 11 > cap; pungs reading cannot beat it.
  assert.equal(r.faan, 10);
});

test('pure one suit, mixed one suit', () => {
  assert.ok(names(scoreHand(P('123m 345m 567m 789m 99m'), { winKind: 0 })).includes('清一色'));
  const r = scoreHand(P('123m 345m 567m 111z 99m'), { winKind: 0 });
  assert.ok(names(r).includes('混一色'));
  assert.ok(!names(r).includes('清一色'));
});

test('dragons: pung 1 each, small three dragons 5, great three dragons 8', () => {
  assert.equal(scoreHand(P('123m 456p 789s 555z 11s', { flowers: [34] }), { winKind: 0 }).faan, 1 + 1);
  const small = scoreHand(P('123m 456p 555z 666z 77z', { flowers: [34] }), { winKind: 0 });
  assert.ok(names(small).includes('小三元'));
  assert.ok(!names(small).includes('番子'));
  const big = scoreHand(P('123m 11p 555z 666z 777z', { flowers: [34] }), { winKind: 0 });
  assert.ok(names(big).includes('大三元'));
});

test('winds: seat and prevailing pungs, double wind counts twice', () => {
  // seat South (1), prevailing East (0)
  const r = scoreHand(P('123m 456p 789s 222z 11s', { flowers: [34] }), { winKind: 0 });
  assert.ok(names(r).includes('門風'));
  const dbl = scoreHand(P('123m 456p 789s 111z 11s', { seatWind: 0, flowers: [35] }), { winKind: 0 });
  assert.equal(dbl.items.filter(i => i.zh === '門風' || i.zh === '圈風').length, 2);
});

test('all pungs 3; concealed self-drawn all pungs is 坎坎糊 8', () => {
  const open = scoreHand(P('222p 333s 99s', { melds: [{ type: 'pung', kind: 0 }, { type: 'pung', kind: 5 }], flowers: [34] }), { winKind: K('9s')[0] });
  assert.ok(names(open).includes('對對糊'));
  const kk = scoreHand(P('111m 666m 222p 333s 99s', { flowers: [34] }), { winKind: K('3s')[0], selfDrawn: true });
  assert.ok(names(kk).includes('坎坎糊'));
  // Won on a discard that completes a pung: that pung is melded, so only 對對糊.
  const disc = scoreHand(P('111m 666m 222p 333s 99s', { flowers: [34] }), { winKind: K('3s')[0], selfDrawn: false });
  assert.ok(names(disc).includes('對對糊'));
  // Won on a discard into the pair: still all concealed.
  const pair = scoreHand(P('111m 666m 222p 333s 99s', { flowers: [34] }), { winKind: K('9s')[0], selfDrawn: false });
  assert.ok(names(pair).includes('坎坎糊'));
});

test('limit hands: thirteen orphans, nine gates, all honours, heavenly', () => {
  const to = scoreHand(P('19m 19p 19s 12345677z'), { winKind: 0 });
  assert.equal(to.limit, true); assert.equal(to.faan, 10); assert.deepEqual(names(to), ['十三么']);
  assert.ok(isThirteenOrphans(countsOf(K('19m 19p 19s 12345677z'))));
  const ng = scoreHand(P('11123455678999m'), { winKind: 4 });
  assert.equal(ng.limit, true); assert.ok(names(ng).includes('九蓮寶燈'));
  assert.equal(scoreHand(P('111z 222z 555z 666z 77z'), { winKind: 27 }).limit, true);
  assert.equal(scoreHand(P('123m 456p 789s 234s 55s'), { winKind: 0, selfDrawn: true, heavenly: true }).limit, true);
});

test('flowers: none 1, seat flower 1, a full set of four 2', () => {
  const base = '123m 456p 789s 234s 22z'; // pair of South = seat wind? seatWind 1 → South pair blocks 平糊
  assert.ok(names(scoreHand(P(base), { winKind: 0 })).includes('無花'));
  assert.ok(names(scoreHand(P(base, { flowers: [35] }), { winKind: 0 })).includes('正花'));
  assert.ok(!names(scoreHand(P(base, { flowers: [34] }), { winKind: 0 })).includes('正花'));
  const set = scoreHand(P(base, { flowers: [34, 35, 36, 37] }), { winKind: 0 });
  assert.ok(names(set).includes('一台花'));
});

test('not a hand returns null', () => {
  assert.equal(scoreHand(P('123m 456p 789s 234s 56s'), { winKind: 0 }), null);
  assert.equal(decompositions(countsOf(K('123m 456p 789s 234s 56s')), 4).length, 0);
});

test('deal: 13 tiles each, dealer 14, bonus tiles replaced, 144 accounted', () => {
  for (let seed = 1; seed < 40; seed++) {
    const h = new Hand({ seed, dealer: seed % 4 });
    h.start();
    h.players.forEach(p => {
      assert.equal(p.hand.length, p.seat === h.dealer ? 14 : 13);
      assert.ok(p.hand.every(id => kindOf(id) < 34));
    });
    accounted(h);
  }
});

function accounted(h) {
  const all = [];
  for (const p of h.players) all.push(...p.hand, ...p.flowers, ...p.discards, ...p.melds.flatMap(m => m.tiles));
  if (h.pendingKong) all.push(h.pendingKong.id);
  all.push(...h.wall.slice(h.front, h.back));
  assert.equal(all.length, 144, 'tile count ' + all.length);
  assert.equal(new Set(all).size, 144, 'duplicate tiles');
}

function handSizesOk(h) {
  for (const p of h.players) {
    const kongs = p.melds.filter(m => m.type === 'kong').length;
    const n = p.hand.length + p.melds.length * 3;
    const expect = h.sets * 3 + ((h.phase === 'turn' && h.turn === p.seat) ? 2 : 1);
    if (h.phase === 'over') continue;
    if (h.phase === 'rob' && h.pendingKong.seat === p.seat) { assert.equal(n, h.sets * 3 + 1, 'rob size'); continue; }
    assert.equal(n, expect, `seat ${p.seat} holds ${n} (phase ${h.phase}, kongs ${kongs})`);
  }
}

test('claims: pung beats chow, nearest winner takes a double ron', () => {
  const h = new Hand({ seed: 3, dealer: 0 });
  h.start();
  // Rig hands: seat 0 discards 5m. Seat 1 can chow, seat 2 can pung.
  h.players[1].hand = [K('4m')[0] * 4, K('6m')[0] * 4, ...h.players[1].hand.filter(i => ![12, 20].includes(i) && kindOf(i) !== 3 && kindOf(i) !== 5).slice(0, 11)];
  h.players[2].hand = [K('5m')[0] * 4 + 1, K('5m')[0] * 4 + 2, ...h.players[2].hand.filter(i => kindOf(i) !== 4).slice(0, 11)];
  const fiveM = K('5m')[0] * 4 + 3;
  // put the 5m into seat 0's hand by swapping with any tile
  const p0 = h.players[0];
  if (!p0.hand.includes(fiveM)) {
    const owner = h.players.find(p => p.hand.includes(fiveM));
    const wallIdx = h.wall.indexOf(fiveM);
    if (owner) { owner.hand[owner.hand.indexOf(fiveM)] = p0.hand[0]; }
    else if (wallIdx >= 0) h.wall[wallIdx] = p0.hand[0];
    p0.hand[0] = fiveM;
  }
  h.drawn = p0.hand[p0.hand.length - 1];
  h.act(0, { type: 'discard', id: fiveM });
  assert.equal(h.phase, 'claim');
  assert.ok(h.claimOptions(1).chows.length > 0);
  assert.ok(h.claimOptions(2).pung);
  h.resolveClaims([null, { type: 'chow', start: 3 }, { type: 'pung' }, null]);
  assert.equal(h.turn, 2);
  assert.equal(h.players[2].melds[0].type, 'pung');
});

function playHand(h, maxSteps = 600) {
  for (let step = 0; step < maxSteps && h.phase !== 'over'; step++) {
    handSizesOk(h);
    if (h.phase === 'turn') {
      const v = h.view(h.turn);
      h.act(h.turn, botTurn(v, h.turnOptions(h.turn)));
    } else {
      const res = [0, 1, 2, 3].map(s => {
        const o = h.claimOptions(s);
        if (!o) return null;
        if (h.phase === 'rob') return o.win ? { type: 'win' } : null;
        return botClaim(h.view(s), o);
      });
      h.resolveClaims(res);
    }
    accounted(h);
  }
  assert.equal(h.phase, 'over', 'hand did not finish');
}

const N = +(process.argv[2] || 120);
test(`${N} bot hands at 3 faan minimum: tiles accounted, payments balance`, () => {
  const stats = { win: 0, draw: 0, self: 0, faan: {} , ms: 0};
  const t0 = Date.now();
  for (let seed = 1; seed <= N; seed++) {
    const h = new Hand({ seed, dealer: seed % 4, prevailing: 0 });
    h.start();
    playHand(h);
    const r = h.result;
    assert.equal(r.payments.reduce((a, b) => a + b, 0), 0);
    if (r.type === 'win') {
      stats.win++; if (r.from === null) stats.self++;
      stats.faan[r.score.faan] = (stats.faan[r.score.faan] || 0) + 1;
      assert.ok(r.score.faan >= 3);
    } else stats.draw++;
  }
  stats.ms = Math.round((Date.now() - t0) / N);
  console.log('     ', JSON.stringify(stats));
  assert.ok(stats.win / N > 0.45, 'bots win too rarely: ' + stats.win + '/' + N);
});

test('match: dealer stays on a dealer win, passes otherwise, East round ends', () => {
  const m = new Match({ seed: 7, rules: { length: 'east' }, firstDealer: 0 });
  let guard = 0;
  while (!m.over && guard++ < 40) {
    const h = m.newHand();
    playHand(h);
    const d = m.dealer;
    const { stays } = m.finishHand();
    if (h.result.type === 'draw' || h.result.winner === h.dealer) assert.equal(stays, true);
    else assert.equal(m.dealer === (d + 1) % 4 || m.over, true);
  }
  assert.equal(m.over, true);
  assert.equal(m.scores.reduce((a, b) => a + b, 0), 0);
});

test('view hides opponents\' concealed tiles', () => {
  const h = new Hand({ seed: 11 });
  h.start();
  const v = h.view(1);
  assert.ok(Array.isArray(v.players[1].hand));
  for (const s of [0, 2, 3]) assert.equal(v.players[s].hand, null);
  assert.ok(sortIds([5, 1, 9], 1).at(-1) === 1);
});

// ---------- Taiwanese 16-tile rules ----------
const TW = { variant: 'tw', minFaan: 0 };
const PT = (concealed, extra = {}) => P(concealed, extra);
const tw = (p, ctx) => scoreHand(p, ctx, TW);

test('tw shanten: five sets and a pair', () => {
  assert.equal(shanten(countsOf(K('123m 456m 789m 234p 567p 99s')), 0, 5), -1);
  assert.equal(shanten(countsOf(K('123m 456m 789m 234p 567p 9s')), 0, 5), 0);
  assert.equal(shanten(countsOf(K('123m 456m 789m 234p 99s')), 1, 5), -1);
});

test('tw all chows on a two-sided wait: 平胡 2 + 門清 1', () => {
  const r = tw(PT('123m 456m 789m 234p 567p 99s'), { winKind: K('4p')[0], selfDrawn: false });
  assert.deepEqual(names(r), ['平胡', '門清'].sort());
  assert.equal(r.faan, 3);
});

test('tw single wait blocks 平胡 and scores 獨聽', () => {
  // 13m waiting on 2m only (the 9s pair is fixed).
  const r = tw(PT('123m 456m 789m 234p 567p 99s'), { winKind: K('2m')[0], selfDrawn: false });
  assert.ok(names(r).includes('獨聽'));
  assert.ok(!names(r).includes('平胡'));
});

test('tw concealed self-draw is 門清自摸 3, not 1 + 1', () => {
  const r = tw(PT('123m 456m 789m 234p 567p 99s', { flowers: [34] }), { winKind: K('4p')[0], selfDrawn: true });
  assert.ok(names(r).includes('門清自摸'));
  assert.ok(!names(r).includes('自摸') && !names(r).includes('門清'));
});

test('tw patterns: all pungs 4, concealed pungs, flushes, dragons', () => {
  const pp = tw(PT('111m 999m 222p 555s 777s 33z', { flowers: [34] }), { winKind: K('3z')[0], selfDrawn: true });
  assert.ok(names(pp).includes('碰碰胡')); assert.ok(names(pp).includes('五暗刻'));
  assert.ok(names(tw(PT('123m 345m 567m 789m 111m 99m'), { winKind: 0, selfDrawn: true })).includes('清一色'));
  assert.ok(names(tw(PT('123m 345m 567m 111z 555z 99m'), { winKind: 0, selfDrawn: true })).includes('混一色'));
  const small = tw(PT('123m 456p 789s 555z 666z 77z'), { winKind: K('2m')[0] });
  assert.ok(names(small).includes('小三元'));
});

test('tw seven pairs and a pung (嚦咕嚦咕) is a hand worth 8', () => {
  const r = tw(PT('11m 22m 33p 44p 55s 66s 77z 999s'), { winKind: K('7z')[0], selfDrawn: false });
  assert.ok(names(r).includes('嚦咕嚦咕'));
  assert.equal(scoreHand(P('11m 22m 33p 44p 55s 66s 77z 999s'), { winKind: 0 }), null, 'not a hand in HK rules');
});

test('tw deal: 16 tiles each, dealer 17, 16 kept back', () => {
  for (let seed = 1; seed < 30; seed++) {
    const h = new Hand({ seed, dealer: seed % 4, rules: TW });
    h.start();
    if (h.phase === 'over') continue;   // a flower win on the deal
    h.players.forEach(p => assert.equal(p.hand.length, p.seat === h.dealer ? 17 : 16));
    assert.equal(h.wallLeft, h.back - h.front - 16);
    accounted(h);
  }
});

test('tw payments: discarder pays alone; dealer tai 1 + 2 per consecutive deal', () => {
  const score = { faan: 3, items: [] };
  const mk = () => { const h = new Hand({ seed: 1, dealer: 0, rules: TW, streak: 2 }); h.start(); return h; };
  // Dealer self-draws: all three pay base + 20 × (3 + 5).
  let h = mk(); h.settleWin(0, null, score, null);
  assert.deepEqual(h.result.payments, [3 * (TW_BASE + TW_PER_TAI * 8), -(TW_BASE + TW_PER_TAI * 8), -(TW_BASE + TW_PER_TAI * 8), -(TW_BASE + TW_PER_TAI * 8)]);
  // Seat 2 wins on seat 1's discard: only seat 1 pays, no dealer tai.
  h = mk(); h.settleWin(2, 1, score, null);
  assert.deepEqual(h.result.payments, [0, -(TW_BASE + TW_PER_TAI * 3), TW_BASE + TW_PER_TAI * 3, 0]);
  // Seat 2 self-draws: the dealer's share carries dealer tai.
  h = mk(); h.settleWin(2, null, score, null);
  assert.equal(h.result.payments[0], -(TW_BASE + TW_PER_TAI * 8));
  assert.equal(h.result.payments[1], -(TW_BASE + TW_PER_TAI * 3));
});

test('tw seven flowers rob the eighth', () => {
  const h = new Hand({ seed: 4, dealer: 0, rules: TW });
  h.start();
  const all = [...h.players.flatMap(p => p.flowers)];
  if (h.phase !== 'over' && all.length >= 1) {
    // Rig: seat 1 holds seven flowers, seat 3 the eighth.
    h.players.forEach(p => { p.flowers = []; });
    h.players[1].flowers = [136, 137, 138, 139, 140, 141, 142];
    h.players[3].flowers = [143];
    h.flowerWin(1, 3);
    assert.equal(h.result.winner, 1);
    assert.equal(h.players[1].flowers.length, 8);
    assert.ok(h.result.payments[3] < 0 && h.result.payments[0] === 0);
  }
});

const NT = Math.max(20, Math.round(N / 2));
test(`${NT} bot hands under Taiwanese rules: tiles accounted, payments balance`, () => {
  const stats = { win: 0, draw: 0, self: 0, tai: {} };
  for (let seed = 1; seed <= NT; seed++) {
    const h = new Hand({ seed, dealer: seed % 4, rules: TW });
    h.start();
    playHand(h);
    const r = h.result;
    assert.equal(r.payments.reduce((a, b) => a + b, 0), 0);
    if (r.type === 'win') { stats.win++; if (r.from === null) stats.self++; stats.tai[r.score.faan] = (stats.tai[r.score.faan] || 0) + 1; }
    else stats.draw++;
  }
  console.log('     ', JSON.stringify(stats));
  assert.ok(stats.win / NT > 0.4, 'bots win too rarely: ' + stats.win + '/' + NT);
});

test('tw match: dealer streak counts consecutive deals and resets on a pass', () => {
  const m = new Match({ seed: 3, rules: { ...TW, length: 'east' }, firstDealer: 0 });
  let guard = 0;
  while (!m.over && guard++ < 40) {
    const h = m.newHand();
    const before = m.streak;
    assert.equal(h.streak, before);
    playHand(h);
    const { stays } = m.finishHand();
    assert.equal(m.streak, stays ? before + 1 : 0);
  }
  assert.equal(m.scores.reduce((a, b) => a + b, 0), 0);
});

// ---------- American rules ----------
const US = { variant: 'us', minFaan: 0 };
const J = JOKER, Fl = FLOWER;
const exp = (kind, n, jokers = 0) => ({ kind, jokers, tiles: new Array(n).fill(kind) });

test('us card: every hand is 14 tiles, can be built from the set, and names a real pattern', () => {
  assert.equal(HANDS.length, CARD.reduce((a, s) => a + s.hands.length, 0));
  for (const h of HANDS) {
    const ts = TARGETS.filter(t => t.hand === h);
    assert.ok(ts.length, `${h.section} ${h.no} has no tiles`);
    for (const t of ts) {
      const where = `${h.section} ${h.no}`;
      assert.equal(t.groups.reduce((a, g) => a + g.n, 0), 14, where);
      let jokers = 0;
      t.kinds.forEach((k, i) => {
        assert.ok(k >= 0 && k <= Fl, where);
        const have = k === Fl ? 8 : 4;
        assert.ok(t.small[i] <= have, where + ' needs too many natural tiles');
        jokers += Math.max(0, t.small[i] + t.big[i] - have);
      });
      assert.ok(jokers <= 8, where);
      if (h.single) assert.ok(t.groups.every(g => g.n < 3), where + ' is singles and pairs');
      // The tiles as written win, for at least the printed value.
      const kinds = t.groups.flatMap(g => new Array(g.n).fill(g.kind));
      if (!jokers) assert.ok(scoreUS(kinds, []).faan >= h.value, where);
    }
  }
});

test('us suits: letters are different suits, digits slide only where the card says so', () => {
  const run = TARGETS.filter(t => t.hand.section === 'Runs' && t.hand.no === 1);
  assert.equal(run.length, 5 * 3, 'five runs in three suits');
  const evens = TARGETS.filter(t => t.hand.section === 'Evens' && t.hand.no === 1);
  assert.equal(evens.length, 3 + 6);
  for (const t of TARGETS.filter(t => t.hand.section === 'Evens' && t.hand.no === 4)) {
    const suit = Math.floor(t.groups[1].kind / 9);
    assert.equal(t.groups[3].kind, [31, 33, 32][suit], 'craks red, dots white, bams green');
  }
});

test('us jokers fill groups of three or more, never singles or pairs', () => {
  const win = K('222m 444m 6666m 8888m');
  assert.equal(scoreUS(win, []).faan, 50, 'no jokers pays double');
  assert.equal(scoreUS([...K('22m 444m 666m 888m'), J, J, J], []).faan, 25);
  // FFFF 22 44 66 8888: a joker in the kong is fine, in a pair it is not.
  assert.equal(scoreUS([Fl, 35, 36, 41, ...K('22m 44m 66m 888p'), J], []).faan, 30, 'any flower or season is a flower');
  assert.equal(scoreUS([Fl, 35, 36, 41, ...K('22m 44m 6m 8888p'), J], []), null);
  assert.equal(scoreUS(K('11m 22m 33m 44m 55m 66m 77m'), []).faan, 50, 'singles and pairs are not doubled');
  assert.equal(scoreUS([...K('11m 22m 33m 44m 55m 66m 7m'), J], []), null);
});

test('us exposures: match a group exactly, bar concealed hands', () => {
  const two = K('2m')[0], eight = K('8m')[0];
  assert.ok(scoreUS(K('444m 6666m 8888m'), [exp(two, 3)]));
  assert.equal(scoreUS(K('444m 6666m 888m'), [exp(two, 4)]), null, 'a kong where the card wants a pung');
  // Evens 5 is concealed: complete in hand, but not with a pung on the rack.
  const c = [Fl, Fl, ...K('222m 44m 666m 88m 88p')];
  assert.equal(scoreUS(c, []).faan, 70);
  assert.equal(scoreUS([Fl, Fl, ...K('44m 666m 88m 88p')], [exp(two, 3)]), null);
  assert.deepEqual(exposures(K('88m 1m'), [], eight).map(e => e.n), [3]);
  assert.deepEqual(exposures([...K('88m'), J], [], eight), [{ n: 3, jokers: 0 }, { n: 4, jokers: 1 }]);
  assert.deepEqual(exposures([J, J], [], J), [], 'a discarded joker is dead');
});

const usAll = h => {
  const ids = h.players.flatMap(p => [...p.hand, ...p.discards, ...p.melds.flatMap(m => m.tiles)]);
  ids.push(...h.wall.slice(h.front, h.back));
  assert.equal(ids.length, 152); assert.equal(new Set(ids).size, 152, 'a tile was lost or copied');
};
const usHand = (seed, extra = {}) => { const h = new Hand({ seed, dealer: seed % 4, handNo: seed, rules: US, ...extra }); h.start(); return h; };
const size = h => h.players.map(p => p.hand.length);

test('us Charleston: right, across, left; one no skips the second; courtesy takes the smaller offer', () => {
  const h = usHand(4);
  const dealt = size(h);
  assert.deepEqual(dealt, [14, 13, 13, 13]);
  for (const dir of [1, 2, 3]) {
    const give = h.players.map(p => p.hand.filter(id => kindOf(id) !== J).slice(0, 3));
    h.resolvePass(give.map(ids => ({ type: 'pass', ids })));
    for (let s = 0; s < 4; s++) assert.deepEqual(h.players[(s + dir) % 4].received, give[s]);
    usAll(h);
  }
  assert.equal(h.passOptions(0).vote, true);
  h.resolvePass([true, true, false, true].map(go => ({ type: 'vote', go })));
  assert.equal(h.passOptions(0).courtesy, true);
  const pick = (s, n) => ({ type: 'pass', ids: h.players[s].hand.filter(id => kindOf(id) !== J).slice(0, n) });
  h.resolvePass([pick(0, 3), pick(1, 0), pick(2, 1), pick(3, 2)]);
  assert.deepEqual(h.players.map(p => p.received.length), [1, 0, 1, 0]);
  assert.deepEqual(size(h), dealt);
  assert.equal(h.phase, 'turn'); assert.equal(h.turn, h.dealer);
  usAll(h);
});

test('us blind pass: unseen tiles move on, and four blind passes move nothing', () => {
  const h = usHand(8);
  for (let i = 0; i < 2; i++) h.resolvePass([]);        // nobody answers: the pass is filled in
  assert.equal(h.passOptions(0).blind, true);
  const own = h.players.map(p => p.hand.filter(id => kindOf(id) !== J).slice(0, 3));
  // Seat 0 passes nothing of its own, so seat 1's tiles (sent left, to seat 0) go on to seat 3.
  h.resolvePass([{ type: 'pass', ids: [] }, ...[1, 2, 3].map(s => ({ type: 'pass', ids: own[s] }))]);
  assert.deepEqual(h.players[3].received, own[1]);
  assert.deepEqual(h.players[0].received, []);
  usAll(h);
  h.resolvePass([0, 1, 2, 3].map(() => ({ type: 'vote', go: true })));
  h.resolvePass([]); h.resolvePass([]);
  const before = h.players.map(p => p.hand.slice());
  h.resolvePass([0, 1, 2, 3].map(() => ({ type: 'pass', ids: [] })));
  assert.deepEqual(h.players.map(p => p.hand), before);
  assert.deepEqual(size(h), [14, 13, 13, 13]);
});

test('us Charleston refuses jokers, tiles not held, repeats and nonsense', () => {
  const h = usHand(3);
  h.players[1].hand[0] = 144; h.wall[h.wall.indexOf(144)] = -1;      // seat 1 holds a joker
  const a = h.players[1].hand[1];
  h.resolvePass([{ type: 'pass', ids: 7 }, { type: 'pass', ids: [144, a, a, 9999] }, null, { type: 'win' }]);
  assert.ok(h.players[1].hand.includes(144));
  assert.deepEqual(size(h).sort(), [13, 13, 13, 14]);
});

const usPlay = () => { const h = usHand(4); while (h.phase === 'charleston') h.resolvePass([]); return h; };
const ids = (...ks) => { const used = {}; return ks.map(k => { used[k] = (used[k] ?? -1) + 1; return k === J ? 144 + used[k] : k >= 34 ? 136 + (k - 34) : k * 4 + used[k]; }); };

test('us call, joker swap, and no win right after a call without a swap', () => {
  const h = usPlay();
  const [two, four, six, eight] = K('2468m');
  h.players[0].hand = [two * 4, ...h.players[0].hand.slice(1)];
  h.players[1].hand = ids(J, J, four, four, four, six, six, six, six, eight, eight, eight, 27);
  h.players[2].hand = [two * 4 + 3, ...ids(...K('13579p 13579s 2z 3z'))];
  h.act(0, { type: 'discard', id: two * 4 });
  const o = h.claimOptions(1);
  assert.equal(o.win, null); assert.deepEqual(o.expose, [{ n: 3, jokers: 2 }]);
  h.resolveClaims([null, { type: 'expose', n: 3 }, null, null]);
  assert.equal(h.turn, 1); assert.equal(h.players[1].melds[0].jokers, 2);
  assert.equal(h.turnOptions(1).win, null);
  h.act(1, { type: 'discard', id: 27 * 4 });
  while (h.phase === 'claim') h.resolveClaims([]);
  assert.equal(h.turn, 2);
  const sw = h.turnOptions(2).swaps;
  assert.equal(sw.length, 1); assert.equal(sw[0].seat, 1);
  h.act(2, { type: 'swap', meld: sw[0].meld });
  assert.equal(h.phase, 'turn'); assert.equal(h.turn, 2);
  assert.equal(h.players[1].melds[0].jokers, 1);
  assert.ok(h.players[2].hand.some(id => kindOf(id) === J));
  assert.ok(h.players[1].melds[0].tiles.includes(two * 4 + 3));
  assert.equal(h.turnOptions(2).swaps.length, 0);
});

test('us payments: discarder double, self-draw all double', () => {
  let h = usPlay(); h.settleWin(2, 1, { faan: 25, items: [] }, null);
  assert.deepEqual(h.result.payments, [-25, -50, 100, -25]);
  h = usPlay(); h.settleWin(2, null, { faan: 50, items: [] }, null);
  assert.deepEqual(h.result.payments, [-100, -100, 300, -100]);
});

test('us view hides other hands and what they were passed', () => {
  const h = usHand(5); h.resolvePass([]);
  const v = h.view(2);
  assert.deepEqual(v.received, h.players[2].received);
  for (const s of [0, 1, 3]) assert.equal(v.players[s].hand, null);
  assert.ok(!JSON.stringify(v.events).includes('ids'));
});

function usPlayOut(h) {
  let guard = 0;
  while (h.phase !== 'over' && guard++ < 3000) {
    if (h.phase === 'charleston') h.resolvePass([0, 1, 2, 3].map(s => botAnswer('pass', h.view(s), h.passOptions(s), true)));
    else if (h.phase === 'turn') h.act(h.turn, botAnswer('turn', h.view(h.turn), h.turnOptions(h.turn), true));
    else h.resolveClaims([0, 1, 2, 3].map(s => { const o = h.claimOptions(s); return o ? botAnswer('claim', h.view(s), o, true) : null; }));
    usAll(h);
    h.players.forEach(p => p.melds.length && assert.ok(fitting(p.melds).length, 'an exposure left no hand to make'));
  }
  assert.equal(h.phase, 'over', 'hand did not finish');
}
const NU = Math.max(40, N);
test(`${NU} us bot hands: tiles accounted, payments balance, some hands drawn`, () => {
  const stats = { win: 0, draw: 0, self: 0, sections: {} };
  for (let seed = 1; seed <= NU; seed++) {
    const h = usHand(seed);
    usPlayOut(h);
    const r = h.result;
    assert.equal(r.payments.reduce((a, b) => a + b, 0), 0);
    if (r.type !== 'win') { stats.draw++; continue; }
    stats.win++; if (r.from === null) stats.self++;
    const sec = HANDS[r.score.hand].section;
    stats.sections[sec] = (stats.sections[sec] || 0) + 1;
    assert.equal(r.score.groups.flatMap(g => g.tiles).filter(k => k != null).length, 14);
  }
  console.log('     ', JSON.stringify(stats));
  assert.ok(stats.win / NU > 0.7, 'bots win too rarely');
  assert.ok(stats.draw > 0, 'bots play too strongly for a person');
});

test('us match: the deal passes after every hand, four hands to a round', () => {
  const m = new Match({ seed: 5, rules: { ...US, length: 'east' }, firstDealer: 2 });
  const dealers = [];
  while (!m.over) { const h = m.newHand(); dealers.push(h.dealer); usPlayOut(h); m.finishHand(); }
  assert.deepEqual(dealers, [2, 3, 0, 1]);
  assert.equal(m.scores.reduce((a, b) => a + b, 0), 0);
});

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
