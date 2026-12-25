// Computer players for American rules. Like ai.js they see only Hand.view(seat).
// A hand is worth the sum, over every hand on the card it could still become, of a weight that falls with the
// tiles missing: more for a missing single or pair (no jokers, no claims), more again for scarce tiles.
// Passing, discarding, calling and joker swaps all pick whatever keeps that sum highest.
import { kindOf } from './rules.js';
import { JOKER, usKind, usCounts, fitting, missing, arrange } from './american.js';

// The computer players hold back, as a table of people does: each looks for only part of the card in a hand
// and lets some useful discards go by. Playing at full strength, four of them finish with half the wall left.
// The player's hints pass easy = false and use the whole card.
export const BOT_KNOWS = 0.2, BOT_MISSES = 0.5;
// 0..1, fixed for this seat, this hand and `n`, so a bot does not change its mind between turns.
function chance(view, n) {
  let h = Math.imul(view.handNo * 31 + view.seat * 7 + view.wallBreak + 1, 0x9e3779b1) ^ Math.imul(n + 11, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
function pool(view, melds, easy) {
  const all = fitting(melds);
  if (!easy) return all;
  const some = all.filter(t => chance(view, t.hand.id) < BOT_KNOWS);
  return some.length ? some : all;
}

function seenCounts(view) {
  const seen = new Array(35).fill(0);
  const add = id => { const k = kindOf(id); if (k !== JOKER) seen[usKind(k)]++; };
  (view.players[view.seat].hand || []).forEach(add);
  for (const p of view.players) { p.discards.forEach(add); for (const m of p.melds) m.tiles.forEach(add); }
  return seen;
}
const total = k => (k === 34 ? 8 : 4);

// How far target t is, in weighted tiles; Infinity when a tile it cannot do without is gone.
function cost(t, c, jokers, seen) {
  let v = 0, big = 0;
  for (let i = 0; i < t.kinds.length; i++) {
    const k = t.kinds[i], s = t.small[i], b = t.big[i];
    const left = total(k) - seen[k];
    const ms = Math.max(0, s - c[k]);
    const mb = Math.max(0, b - Math.max(0, c[k] - s));
    if (ms) {
      if (ms > left) return Infinity;
      v += ms * (1.35 + (left - ms < 1 ? 0.5 : left - ms < 2 ? 0.2 : 0));
    }
    if (mb) {
      big += mb;
      const short = Math.max(0, mb - Math.max(0, left - ms));   // only jokers can cover these
      v += short * 0.7;
    }
  }
  v += Math.max(0, big - jokers) * (t.hand.concealed ? 1.25 : 0.95);
  return v - (t.hand.value - 25) * 0.012;
}

const TEMPER = 1.5;
function worth(targets, c, jokers, seen) {
  let sum = 0;
  for (const t of targets) { const v = cost(t, c, jokers, seen); if (v < 12) sum += Math.exp(-TEMPER * v); }
  return Math.log(sum + 1e-12);
}

// How useful tile k looks to the players who have shown two or more groups.
function danger(view, k) {
  let d = 0;
  for (const p of view.players) {
    if (p.seat === view.seat || !p.melds.length) continue;
    const fits = fitting(p.melds);
    if (!fits.length) continue;
    const share = fits.filter(t => t.kinds.includes(k)).length / fits.length;
    d += share * [0, 0.15, 0.7, 1.4, 2][Math.min(4, p.melds.length)];
  }
  return d;
}

// Every kind in hand with the worth of the hand once one of it is gone, best first. Jokers are never offered.
function rankDiscards(view, targets, c, jokers, seen, caution = 1) {
  const out = [];
  for (let k = 0; k < 35; k++) {
    if (!c[k]) continue;
    c[k]--;
    const w = worth(targets, c, jokers, seen);
    c[k]++;
    out.push({ k, w, score: w - (caution ? danger(view, k) * caution : 0) });
  }
  return out.sort((a, b) => b.score - a.score);
}

export function usTurn(view, opts, easy) {
  if (opts.win) return { type: 'win' };
  const me = view.players[view.seat];
  const { c, jokers } = usCounts(me.hand.map(kindOf));
  const seen = seenCounts(view);
  const targets = pool(view, me.melds, easy);
  const now = worth(targets, c, jokers, seen);
  for (const s of opts.swaps || []) {
    c[s.kind]--;
    const after = worth(targets, c, jokers + 1, seen);
    c[s.kind]++;
    if (after >= now - 1e-9) return { type: 'swap', meld: s.meld };
  }
  const best = rankDiscards(view, targets, c, jokers, seen)[0];
  if (!best) return { type: 'discard', id: me.hand.at(-1) };
  return { type: 'discard', id: me.hand.filter(id => usKind(kindOf(id)) === best.k).at(-1) };
}

export function usClaim(view, o, easy) {
  if (o.win) return { type: 'win' };
  if (easy && chance(view, 1000 + view.lastDiscard.id) < BOT_MISSES) return null;
  const me = view.players[view.seat];
  const k = usKind(kindOf(view.lastDiscard.id));
  const { c, jokers } = usCounts(me.hand.map(kindOf));
  const seen = seenCounts(view);
  const before = worth(pool(view, me.melds, easy), c, jokers, seen);
  let best = null;
  for (const e of o.expose) {
    const d = c.slice();
    d[k] -= e.n - 1 - e.jokers;
    const melds = [...me.melds, { kind: k, tiles: new Array(e.n), jokers: e.jokers }];
    const r = rankDiscards(view, pool(view, melds, easy), d, jokers - e.jokers, seen, 0)[0];
    if (r && (!best || r.w > best.w)) best = { n: e.n, w: r.w };
  }
  return best && best.w > before + 0.25 ? { type: 'expose', n: best.n } : null;
}

// The Charleston: which tiles to send on, whether to go round again, and what to offer across.
export function usPass(view, o, easy) {
  const me = view.players[view.seat];
  const ids = me.hand.slice();
  const { c, jokers } = usCounts(ids.map(kindOf));
  const seen = seenCounts(view);
  const targets = pool(view, [], easy);
  if (o.vote) return { type: 'vote', go: Math.min(...targets.map(t => missing(t, c, jokers))) > 3 };
  const out = [];
  let now = worth(targets, c, jokers, seen);
  while (out.length < 3) {
    const best = rankDiscards(view, targets, c, jokers, seen, 0)[0];
    if (!best || (out.length >= o.min && now - best.w > 0.5)) break;
    const id = ids.filter(i => usKind(kindOf(i)) === best.k).at(-1);
    ids.splice(ids.indexOf(id), 1);
    c[best.k]--;
    now = best.w;
    out.push(id);
  }
  return { type: 'pass', ids: out };
}

// ---------- for the player's hints ----------

// The best target for each hand on the card, nearest first: { hand, away, groups }. `away` counts the tiles
// still missing. Hands that need a tile nobody can get any more are left out.
export function closest(view) {
  const me = view.players[view.seat];
  const kinds = (me.hand || []).map(kindOf);
  const { c, jokers } = usCounts(kinds);
  const seen = seenCounts(view);
  const best = new Map();
  for (const t of fitting(me.melds)) {
    const v = cost(t, c, jokers, seen);
    const b = best.get(t.hand.id);
    if (v < Infinity && (!b || v < b.v)) best.set(t.hand.id, { t, v });
  }
  return [...best.values()].sort((a, b) => a.v - b.v)
    .map(({ t }) => ({ hand: t.hand, away: missing(t, c, jokers), groups: arrange(t, kinds, me.melds) }));
}

// Kinds that would complete these 13 tiles.
export function usReady(kinds, melds) {
  const { c, jokers } = usCounts(kinds);
  const one = fitting(melds).filter(t => missing(t, c, jokers) === 1);
  const out = [];
  for (let k = 0; k < 35; k++) {
    if (!one.some(t => t.kinds.includes(k))) continue;
    c[k]++;
    if (one.some(t => missing(t, c, jokers) === 0)) out.push(k);
    c[k]--;
  }
  if (one.some(t => missing(t, c, jokers + 1) === 0)) out.push(JOKER);
  return out;
}

// Tiles missing for the nearest hand.
export function usAway(kinds, melds) {
  const { c, jokers } = usCounts(kinds);
  return Math.min(...fitting(melds).map(t => missing(t, c, jokers)));
}
