// Mahjong rules: Hong Kong old style. Plain state, no DOM, no timing, no network.
// `node tests/mahjong-rules.mjs` tests it. The page (index.html) drives a Match of Hands and the
// network layer sends each seat only Hand.view(seat), so a guest never holds a tile it cannot see.
//
// American rules (variant 'us') live partly in american.js, which holds the card of hands and the scoring.
//
// Tiles: 144 ids, or 152 with the eight American jokers (ids 144..151, kind 42). Ids 0..135 are four copies of 34 kinds (kind = id >> 2); 136..143 are the eight
// bonus tiles, one each (kind = 34 + id - 136).
//   kinds 0-8 characters 萬 1-9, 9-17 dots 筒 1-9, 18-26 bamboo 索 1-9,
//   27-30 winds 東南西北, 31-33 dragons 中 (red) 發 (green) 白 (white),
//   34-37 flowers 梅蘭菊竹, 38-41 seasons 春夏秋冬 (each numbered 1-4, matching seat winds E S W N).
// Seats 0-3 are fixed places at the table. Play runs 0 → 1 → 2 → 3 (counter-clockwise seen from above,
// so seat+1 sits on your right). Seat winds follow the dealer: the dealer is East.

import { JOKER, GROUP_EN, usKind, scoreUS, exposures } from './american.js';

export const KIND_COUNT = 34;
export const WIND_ZH = ['東', '南', '西', '北'];
export const WIND_EN = ['East', 'South', 'West', 'North'];
export const SUIT_EN = ['Characters', 'Dots', 'Bamboo'];
export const DRAGON_EN = ['Red', 'Green', 'White'];
export const FLOWER_EN = ['Plum', 'Orchid', 'Chrysanthemum', 'Bamboo'];
export const SEASON_EN = ['Spring', 'Summer', 'Autumn', 'Winter'];

export const kindOf = id => (id < 136 ? id >> 2 : id < 144 ? 34 + id - 136 : JOKER);
export const isSuited = k => k < 27;
export const suitOf = k => (k < 27 ? Math.floor(k / 9) : -1);
export const rankOf = k => (k < 27 ? (k % 9) + 1 : 0);
export const isHonor = k => k >= 27 && k < 34;
export const isWind = k => k >= 27 && k <= 30;
export const isDragon = k => k >= 31 && k <= 33;
export const isBonus = k => k >= 34 && k !== JOKER;
export const isTerminal = k => k < 27 && (k % 9 === 0 || k % 9 === 8);
export const isOrphan = k => isTerminal(k) || isHonor(k);
export const ORPHANS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

export function kindName(k) {
  if (k === JOKER) return 'Joker';
  if (k < 27) return rankOf(k) + ' ' + SUIT_EN[suitOf(k)];
  if (k < 31) return WIND_EN[k - 27] + ' wind';
  if (k < 34) return DRAGON_EN[k - 31] + ' dragon';
  if (k < 38) return FLOWER_EN[k - 34] + ' (flower ' + (k - 33) + ')';
  return SEASON_EN[k - 38] + ' (season ' + (k - 37) + ')';
}
// Short label, e.g. "3m", "7p", "E", "Rd", "F2".
export function kindShort(k) {
  if (k < 27) return rankOf(k) + 'mps'[suitOf(k)];
  if (k < 31) return 'ESWN'[k - 27];
  if (k < 34) return ['Rd', 'Gd', 'Wd'][k - 31];
  if (k < 38) return 'F' + (k - 33);
  return 'S' + (k - 37);
}

// Seeded PRNG so a seed reproduces a deal (?seed=N, tests, and the host's shuffle).
export function makeRng(seed) {
  let a = (seed >>> 0) || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// variant 'hk': Hong Kong old style (13 tiles, faan, minimum faan, half-gun payment).
// variant 'tw': Taiwanese / Taipei 16-tile (five sets and a pair, tai, no minimum, 16 tiles kept back,
// the discarder pays alone, dealer tai on every payment the dealer makes or receives).
// variant 'us': American (13 tiles, eight jokers, the Charleston, hands from the card in american.js, no chows).
export const DEFAULT_RULES = { variant: 'hk', minFaan: 3, cap: 10, length: 'east' };
export const setsFor = rules => (rules && rules.variant === 'tw' ? 5 : 4);
export const TW_BASE = 100, TW_PER_TAI = 20;   // the common "100 / 20" table: base plus 20 a tai

// Half-spicy (半辣) doubling table: points for 0..10 faan. A limit hand scores the cap.
export const POINTS = [1, 2, 4, 8, 16, 24, 32, 48, 64, 96, 128];
export const pointsFor = (faan, cap = 10) => POINTS[Math.min(faan, cap, POINTS.length - 1)];

export function countsOf(kinds) {
  const c = new Array(KIND_COUNT).fill(0);
  for (const k of kinds) if (k < KIND_COUNT) c[k]++;
  return c;
}

// ---------- hand shape ----------

// Every way to split the concealed counts into `need` sets (pung or chow) plus one pair.
export function decompositions(counts, need) {
  const out = [];
  const c = counts.slice();
  const sets = [];
  function rec(i) {
    while (i < KIND_COUNT && c[i] === 0) i++;
    if (i === KIND_COUNT) { if (sets.length === need) out.push(sets.slice()); return; }
    if (sets.length >= need) return;
    if (c[i] >= 3) { c[i] -= 3; sets.push({ type: 'pung', kind: i }); rec(i); sets.pop(); c[i] += 3; }
    if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
      c[i]--; c[i + 1]--; c[i + 2]--;
      sets.push({ type: 'chow', kind: i }); rec(i); sets.pop();
      c[i]++; c[i + 1]++; c[i + 2]++;
    }
  }
  for (let p = 0; p < KIND_COUNT; p++) {
    if (c[p] < 2) continue;
    c[p] -= 2;
    const before = out.length;
    rec(0);
    for (let j = before; j < out.length; j++) out[j] = { pair: p, sets: out[j] };
    c[p] += 2;
  }
  return out;
}

export function isThirteenOrphans(counts) {
  let pair = false;
  for (let k = 0; k < KIND_COUNT; k++) {
    const orphan = ORPHANS.includes(k);
    if (!orphan && counts[k]) return false;
    if (orphan) { if (counts[k] === 0) return false; if (counts[k] === 2) pair = true; if (counts[k] > 2) return false; }
  }
  return pair;
}

// Standard shanten (tiles away from ready, -1 = complete) for `total` sets + a pair (4 in Hong Kong rules,
// 5 in Taiwanese), with `melds` sets already fixed, plus thirteen orphans for a 13-tile hand with no melds.
export function shanten(counts, melds = 0, total = 4) {
  const c = counts.slice();
  let best = 2 * total;
  const maxSets = total - melds;
  function rec(i, sets, partials, pair) {
    while (i < KIND_COUNT && c[i] === 0) i++;
    if (i === KIND_COUNT) {
      const p = Math.min(partials, maxSets - sets);
      const s = 2 * total - 2 * (sets + melds) - p - pair;
      if (s < best) best = s;
      return;
    }
    // Upper bound prune: even turning everything left into sets cannot beat best.
    if (c[i] >= 3) { c[i] -= 3; if (sets < maxSets) rec(i, sets + 1, partials, pair); c[i] += 3; }
    if (i < 27 && i % 9 <= 6 && c[i + 1] && c[i + 2] && sets < maxSets) {
      c[i]--; c[i + 1]--; c[i + 2]--; rec(i, sets + 1, partials, pair); c[i]++; c[i + 1]++; c[i + 2]++;
    }
    if (c[i] >= 2) {
      c[i] -= 2;
      if (!pair) rec(i, sets, partials, 1);
      if (sets + partials < maxSets) rec(i, sets, partials + 1, pair);
      c[i] += 2;
    }
    if (i < 27 && sets + partials < maxSets) {
      if (i % 9 <= 7 && c[i + 1]) { c[i]--; c[i + 1]--; rec(i, sets, partials + 1, pair); c[i]++; c[i + 1]++; }
      if (i % 9 <= 6 && c[i + 2]) { c[i]--; c[i + 2]--; rec(i, sets, partials + 1, pair); c[i]++; c[i + 2]++; }
    }
    const n = c[i]; c[i] = 0; rec(i + 1, sets, partials, pair); c[i] = n;
  }
  rec(0, 0, 0, 0);
  if (melds === 0 && total === 4) {
    let kinds = 0, pair = 0;
    for (const k of ORPHANS) { if (counts[k]) kinds++; if (counts[k] >= 2) pair = 1; }
    best = Math.min(best, 13 - kinds - pair);
  }
  return best;
}

// ---------- scoring ----------

// Faan for a winning hand. `p` = { concealed: kinds incl. the winning tile, melds, flowers: bonus kinds,
// seatWind 0-3, prevailing 0-3 }, `ctx` = { winKind, selfDrawn, lastTile, afterKong, robbing, heavenly,
// earthly }. Returns the best reading { faan, limit, items: [{ zh, en, faan }] } or null if the tiles
// do not form a hand.
export function scoreHand(p, ctx, rules = DEFAULT_RULES) {
  if (rules.variant === 'tw') return scoreHandTW(p, ctx);
  const cap = rules.cap || 10;
  const counts = countsOf(p.concealed);
  const melds = p.melds || [];
  const open = melds.some(m => !m.concealed);
  const flowerItems = flowerFaan(p.flowers || [], p.seatWind);
  const situational = [];
  if (ctx.selfDrawn) situational.push(['自摸', 'Self-drawn', 1]);
  if (!open) situational.push(['門前清', 'Concealed hand', 1]);
  if (ctx.afterKong) situational.push(['槓上開花', 'Win on a kong replacement', 1]);
  if (ctx.robbing) situational.push(['搶槓', 'Robbing the kong', 1]);
  if (ctx.lastTile && ctx.selfDrawn) situational.push(['海底撈月', 'Last tile of the wall', 1]);
  if (ctx.lastTile && !ctx.selfDrawn) situational.push(['河底撈魚', 'Last discard', 1]);
  const limits = [];
  if (ctx.heavenly) limits.push(['天糊', 'Heavenly hand']);
  if (ctx.earthly) limits.push(['地糊', 'Earthly hand']);
  if ((p.flowers || []).length === 8) limits.push(['八仙過海', 'All eight flowers']);

  const finish = (items, limitItems) => {
    if (limitItems.length) {
      return { faan: cap, limit: true, items: limitItems.map(([zh, en]) => ({ zh, en, faan: cap, limit: true })) };
    }
    const all = items.map(([zh, en, faan]) => ({ zh, en, faan }));
    const sum = all.reduce((a, b) => a + b.faan, 0);
    return { faan: Math.min(sum, cap), limit: sum >= cap, items: all };
  };

  let best = null;
  const consider = r => {
    if (!best || r.faan > best.faan || (r.faan === best.faan && r.items.length > best.items.length)) best = r;
  };

  if (melds.length === 0 && isThirteenOrphans(counts)) {
    consider(finish([], [['十三么', 'Thirteen orphans'], ...limits]));
  }
  for (const d of decompositions(counts, 4 - melds.length)) {
    const sets = [
      ...melds.map(m => ({ type: m.type, kind: m.kind, concealed: !!m.concealed })),
      // A pung completed by the winning discard counts as melded (exposed), unless the tile went to the pair.
      ...d.sets.map(s => ({ type: s.type, kind: s.kind, concealed: true })),
    ];
    if (!ctx.selfDrawn && ctx.winKind !== d.pair) {
      const viaChow = d.sets.some(s => s.type === 'chow' && ctx.winKind >= s.kind && ctx.winKind <= s.kind + 2);
      if (!viaChow) {
        const i = sets.findIndex((s, j) => j >= melds.length && s.type === 'pung' && s.kind === ctx.winKind);
        if (i >= 0) sets[i].concealed = false;
      }
    }
    consider(finish([...patternFaan(sets, d.pair, p, counts, open), ...situational, ...flowerItems],
      [...patternLimits(sets, d.pair, p, counts, open, ctx), ...limits]));
  }
  return best;
}

// Every reading of the tiles as `need` sets plus a pair, with melds first. A pung completed by the winning
// discard counts as melded (exposed), unless the tile can be read into the pair or a chow.
function arrangements(counts, melds, need, ctx) {
  return decompositions(counts, need).map(d => {
    const sets = [
      ...melds.map(m => ({ type: m.type, kind: m.kind, concealed: !!m.concealed, melded: !m.concealed })),
      ...d.sets.map(s => ({ type: s.type, kind: s.kind, concealed: true, melded: false })),
    ];
    if (!ctx.selfDrawn && ctx.winKind !== d.pair) {
      const viaChow = d.sets.some(s => s.type === 'chow' && ctx.winKind >= s.kind && ctx.winKind <= s.kind + 2);
      if (!viaChow) {
        const i = sets.findIndex((s, j) => j >= melds.length && s.type === 'pung' && s.kind === ctx.winKind);
        if (i >= 0) sets[i].concealed = false;
      }
    }
    return { sets, pair: d.pair };
  });
}

// Seven pairs and a pung, all concealed: the 16-tile special hand 嚦咕嚦咕.
function isLiguLigu(counts) {
  let pairs = 0, pungs = 0;
  for (const n of counts) { if (n === 2) pairs++; else if (n === 3) pungs++; else if (n !== 0) return false; }
  return pairs === 7 && pungs === 1;
}

function completeTW(counts, melds) {
  return decompositions(counts, 5 - melds).length > 0 || (melds === 0 && isLiguLigu(counts));
}

// Tai for a Taiwanese 16-tile hand. Same inputs as scoreHand. No minimum and no cap; dealer tai are not
// part of the hand: they go on each payment the dealer makes or receives (see Hand.settleWin).
export function scoreHandTW(p, ctx) {
  const counts = countsOf(p.concealed);
  const melds = p.melds || [];
  const open = melds.some(m => !m.concealed);
  const fl = p.flowers || [];
  const common = [];
  if (!open && ctx.selfDrawn) common.push(['門清自摸', 'Concealed hand, self-drawn', 3]);
  else {
    if (ctx.selfDrawn) common.push(['自摸', 'Self-drawn', 1]);
    if (!open) common.push(['門清', 'Concealed hand', 1]);
  }
  if (ctx.afterKong) common.push(['槓上開花', 'Win on a kong replacement', 1]);
  if (ctx.robbing) common.push(['搶槓', 'Robbing the kong', 1]);
  if (ctx.lastTile && ctx.selfDrawn) common.push(['海底撈月', 'Last tile before the dead wall', 1]);
  if (ctx.lastTile && !ctx.selfDrawn) common.push(['河底撈魚', 'Last discard', 1]);
  if (ctx.heavenly) common.push(['天胡', 'Heavenly hand', 16]);
  if (ctx.earthly) common.push(['地胡', 'Earthly hand', 16]);
  for (const [base, zhSet, enSet, zhOne, enOne] of [
    [34, '四君子', 'All four flowers', '花牌', 'Seat flower'],
    [38, '四季', 'All four seasons', '花牌', 'Seat season'],
  ]) {
    const have = fl.filter(k => k >= base && k < base + 4);
    if (have.length === 4) common.push([zhSet, enSet, 2]);
    else if (have.includes(base + p.seatWind)) common.push([zhOne, enOne, 1]);
  }

  // Single wait: only one tile kind would have completed the hand (edge, closed or pair wait).
  const pre = counts.slice();
  pre[ctx.winKind]--;
  let waits = 0;
  for (let k = 0; k < KIND_COUNT && waits < 2; k++) {
    if (pre[k] >= 4) continue;
    pre[k]++;
    if (completeTW(pre, melds.length)) waits++;
    pre[k]--;
  }
  const single = waits === 1;

  let best = null;
  const consider = items => {
    const all = items.map(([zh, en, faan]) => ({ zh, en, faan }));
    const faan = all.reduce((a, b) => a + b.faan, 0);
    if (!best || faan > best.faan) best = { faan, limit: false, items: all };
  };
  if (melds.length === 0 && isLiguLigu(counts)) consider([['嚦咕嚦咕', 'Seven pairs and a pung', 8], ...common]);
  for (const { sets, pair } of arrangements(counts, melds, 5 - melds.length, ctx)) {
    consider([...patternTai(sets, pair, p, ctx, single, fl, melds), ...common]);
  }
  return best;
}

function patternTai(sets, pair, p, ctx, single, fl, melds) {
  const items = [];
  const kinds = [pair, ...sets.map(s => s.kind)];
  const pungs = sets.filter(s => s.type !== 'chow');
  const suits = new Set(kinds.filter(isSuited).map(suitOf));
  const honors = kinds.some(isHonor);
  if (!suits.size) items.push(['字一色', 'All honours', 16]);
  else if (suits.size === 1 && !honors) items.push(['清一色', 'One suit only', 8]);
  else if (suits.size === 1) items.push(['混一色', 'One suit plus honours', 4]);
  if (pungs.length === 5) items.push(['碰碰胡', 'All pungs', 4]);
  const hidden = pungs.filter(s => s.concealed).length;
  if (hidden === 5) items.push(['五暗刻', 'Five concealed pungs', 8]);
  else if (hidden === 4) items.push(['四暗刻', 'Four concealed pungs', 5]);
  else if (hidden === 3) items.push(['三暗刻', 'Three concealed pungs', 2]);
  const dragons = pungs.filter(s => isDragon(s.kind)).length;
  if (dragons === 3) items.push(['大三元', 'Great three dragons', 8]);
  else if (dragons === 2 && isDragon(pair)) items.push(['小三元', 'Small three dragons', 4]);
  else for (const s of pungs) if (isDragon(s.kind)) items.push(['三元牌', DRAGON_EN[s.kind - 31] + ' dragon pung', 1]);
  const winds = pungs.filter(s => isWind(s.kind)).length;
  if (winds === 4) items.push(['大四喜', 'Great four winds', 16]);
  else if (winds === 3 && isWind(pair)) items.push(['小四喜', 'Small four winds', 8]);
  else for (const s of pungs) {
    if (s.kind === 27 + p.seatWind) items.push(['門風', 'Seat wind pung (' + WIND_EN[p.seatWind] + ')', 1]);
    if (s.kind === 27 + p.prevailing) items.push(['圈風', 'Prevailing wind pung (' + WIND_EN[p.prevailing] + ')', 1]);
  }
  const allMelded = melds.length === 5 && melds.every(m => !m.concealed);
  if (allMelded && !ctx.selfDrawn) items.push(['全求人', 'Every set melded, won on a discard', 2]);
  else if (single) items.push(['獨聽', 'Single wait', 1]);
  if (sets.every(s => s.type === 'chow') && !isHonor(pair) && !fl.length && !ctx.selfDrawn && !single) {
    items.push(['平胡', 'All chows, no honours or flowers, won on a discard', 2]);
  }
  return items;
}

function flowerFaan(flowers, seatWind) {
  if (flowers.length === 0) return [['無花', 'No flowers', 1]];
  const items = [];
  for (const [base, zhSet, enSet, zhOne, enOne] of [
    [34, '一台花', 'All four flowers', '正花', 'Seat flower'],
    [38, '一台花', 'All four seasons', '正花', 'Seat season'],
  ]) {
    const have = flowers.filter(k => k >= base && k < base + 4);
    if (have.length === 4) items.push([zhSet, enSet, 2]);
    else if (have.includes(base + seatWind)) items.push([zhOne, enOne, 1]);
  }
  return items;
}

function patternLimits(sets, pair, p, counts, open, ctx) {
  const out = [];
  const kinds = [pair, ...sets.map(s => s.kind)];
  const allPung = sets.every(s => s.type !== 'chow');
  const windPungs = sets.filter(s => s.type !== 'chow' && isWind(s.kind)).length;
  if (kinds.every(isHonor) && sets.every(s => s.type !== 'chow')) out.push(['字一色', 'All honours']);
  if (allPung && kinds.every(isTerminal)) out.push(['清么九', 'All terminals']);
  if (windPungs === 4) out.push(['大四喜', 'Great four winds']);
  if (sets.filter(s => s.type === 'kong').length === 4) out.push(['十八羅漢', 'Four kongs']);
  if (!open && (p.melds || []).length === 0) {
    const suit = suitOf(pair);
    if (suit >= 0) {
      const c = counts.slice(suit * 9, suit * 9 + 9);
      const total = c.reduce((a, b) => a + b, 0);
      const base = [3, 1, 1, 1, 1, 1, 1, 1, 3];
      if (total === 14 && c.every((n, i) => n >= base[i])) out.push(['九蓮寶燈', 'Nine gates']);
    }
  }
  return out;
}

function patternFaan(sets, pair, p, counts, open) {
  const items = [];
  const kinds = [pair, ...sets.map(s => s.kind)];
  const pungs = sets.filter(s => s.type !== 'chow');
  const allPung = pungs.length === 4;
  const suits = new Set(kinds.filter(isSuited).map(suitOf));
  const honors = kinds.some(isHonor);
  if (suits.size === 1 && !honors) items.push(['清一色', 'Pure one suit', 7]);
  else if (suits.size === 1 && honors) items.push(['混一色', 'Mixed one suit', 3]);

  const concealedPungs = pungs.filter(s => s.concealed).length;
  if (allPung && concealedPungs === 4) items.push(['坎坎糊', 'All concealed pungs', 8]);
  else if (allPung) items.push(['對對糊', 'All pungs', 3]);

  if (sets.every(s => s.type === 'chow') && !isDragon(pair) && pair !== 27 + p.seatWind && pair !== 27 + p.prevailing) {
    items.push(['平糊', 'All chows', 1]);
  }
  if (allPung && kinds.every(isOrphan) && honors) items.push(['混么九', 'Mixed terminals and honours', 1]);

  const dragonPungs = pungs.filter(s => isDragon(s.kind)).length;
  if (dragonPungs === 3) items.push(['大三元', 'Great three dragons', 8]);
  else if (dragonPungs === 2 && isDragon(pair)) items.push(['小三元', 'Small three dragons', 5]);
  else for (const s of pungs) if (isDragon(s.kind)) items.push(['番子', DRAGON_EN[s.kind - 31] + ' dragon pung', 1]);

  const windPungs = pungs.filter(s => isWind(s.kind)).length;
  if (windPungs === 3 && isWind(pair)) items.push(['小四喜', 'Small four winds', 6]);
  else if (windPungs < 4) {
    for (const s of pungs) {
      if (s.kind === 27 + p.seatWind) items.push(['門風', 'Seat wind pung (' + WIND_EN[p.seatWind] + ')', 1]);
      if (s.kind === 27 + p.prevailing) items.push(['圈風', 'Prevailing wind pung (' + WIND_EN[p.prevailing] + ')', 1]);
    }
  }
  return items;
}

// ---------- one hand of play ----------

// The American Charleston: three tiles right, across, left; the same in reverse if all four agree; then a
// courtesy swap of up to three with the player across. `dir` counts seats to the right. On a `blind` pass a
// player may send on incoming tiles unseen in place of their own.
export const CHARLESTON = [
  { dir: 1, to: 'right' }, { dir: 2, to: 'across' }, { dir: 3, to: 'left', blind: true },
  { vote: true },
  { dir: 3, to: 'left' }, { dir: 2, to: 'across' }, { dir: 1, to: 'right', blind: true },
  { dir: 2, to: 'across', courtesy: true },
];

let MELD_SEQ = 0;

export class Hand {
  // opts: { rules, dealer (seat), prevailing (0-3), seed, handNo }
  constructor(opts = {}) {
    this.rules = { ...DEFAULT_RULES, ...(opts.rules || {}) };
    this.dealer = opts.dealer || 0;
    this.prevailing = opts.prevailing || 0;
    this.handNo = opts.handNo || 1;
    this.streak = opts.streak || 0;     // consecutive extra deals by this dealer (連莊)
    this.tw = this.rules.variant === 'tw';
    this.us = this.rules.variant === 'us';
    this.passStep = 0;           // index into CHARLESTON while the phase is 'charleston'
    this.swapped = false;        // the turn player took a joker this turn
    this.sets = setsFor(this.rules);
    this.reserve = this.tw ? 16 : 0;    // tiles kept back at the end of the wall
    this.rng = makeRng(opts.seed ?? (Math.random() * 2 ** 32));
    this.players = [0, 1, 2, 3].map(seat => ({
      seat, wind: (seat - this.dealer + 4) % 4, hand: [], melds: [], flowers: [], discards: [],
    }));
    this.events = [];
    this.seq = 0;
    this.phase = 'deal';
    this.turn = this.dealer;
    this.drawn = null;           // id of the tile the turn player just drew
    this.lastDiscard = null;     // { id, seat }
    this.pendingKong = null;     // { seat, id, meld } while others may rob an added kong
    this.afterKong = false;      // the turn player's tile came from a kong replacement
    this.discardCount = 0;
    this.claimed = false;        // any claim happened (ends heavenly/earthly chances)
    this.result = null;
  }

  log(e) { e.n = ++this.seq; this.events.push(e); if (this.events.length > 64) this.events.shift(); }

  start() {
    const ids = Array.from({ length: this.us ? 152 : 144 }, (_, i) => i);
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    this.wall = ids;
    this.front = 0;              // next index drawn from the front
    this.back = ids.length;      // one past the next index drawn from the back (replacements)
    this.wallBreak = Math.floor(this.rng() * 72) * 2;
    for (let r = 0; r < this.sets * 3 + 1; r++) for (let i = 0; i < 4; i++) this.players[(this.dealer + i) % 4].hand.push(this.wall[this.front++]);
    this.players[this.dealer].hand.push(this.wall[this.front++]);
    if (this.us) {
      this.phase = 'charleston';
      this.log({ t: 'start', dealer: this.dealer });
      return;
    }
    // Bonus tiles are set aside and replaced from the back, dealer first, until nobody holds one.
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < 4; i++) {
        const pl = this.players[(this.dealer + i) % 4];
        for (const id of pl.hand.filter(id => isBonus(kindOf(id)))) {
          pl.hand.splice(pl.hand.indexOf(id), 1);
          pl.flowers.push(id);
          this.log({ t: 'flower', seat: pl.seat, id });
          if (this.back > this.front) { pl.hand.push(this.wall[--this.back]); again = true; }
        }
      }
    }
    this.phase = 'turn';
    this.turn = this.dealer;
    this.drawn = this.players[this.dealer].hand[this.players[this.dealer].hand.length - 1];
    this.log({ t: 'start', dealer: this.dealer });
    if (this.tw) {
      // Flowers dealt: eight to one player wins outright; seven to one and the eighth to another is robbed.
      const eight = this.players.find(p => p.flowers.length === 8);
      const seven = this.players.find(p => p.flowers.length === 7);
      if (eight) this.flowerWin(eight.seat, null);
      else if (seven) {
        const one = this.players.find(p => p !== seven && p.flowers.length === 1);
        if (one) this.flowerWin(seven.seat, one.seat);
      }
    }
  }

  // ---------- the Charleston ----------

  passOptions(seat) {
    if (this.phase !== 'charleston') return null;
    const st = CHARLESTON[this.passStep];
    return { step: this.passStep, ...st, min: st.blind || st.courtesy ? 0 : 3, seat };
  }

  // responses[seat] = { type: 'vote', go } on the vote, else { type: 'pass', ids }. A missing or invalid pass
  // is filled from the end of the hand, so one bad answer cannot stop the table.
  resolvePass(responses) {
    if (this.phase !== 'charleston') throw new Error('no pass pending');
    const st = CHARLESTON[this.passStep];
    if (st.vote) {
      const go = [0, 1, 2, 3].every(s => responses[s]?.type === 'vote' && responses[s].go);
      this.log({ t: 'vote', go, stoppedBy: go ? null : [0, 1, 2, 3].find(s => !responses[s]?.go) });
      this.passStep = go ? this.passStep + 1 : CHARLESTON.length - 1;
      return;
    }
    const out = this.players.map((pl, s) => {
      const can = pl.hand.filter(id => kindOf(id) !== JOKER);
      const ids = [...new Set(Array.isArray(responses[s]?.ids) ? responses[s].ids : [])].filter(id => can.includes(id)).slice(0, 3);
      if (st.blind || st.courtesy) return ids;
      for (let i = can.length - 1; ids.length < 3; i--) if (!ids.includes(can[i])) ids.push(can[i]);
      return ids;
    });
    const taken = [[], [], [], []];
    if (st.courtesy) {
      for (const [a, b] of [[0, 2], [1, 3]]) {
        const n = Math.min(out[a].length, out[b].length);
        taken[b] = out[a].slice(0, n); taken[a] = out[b].slice(0, n);
        out[a].length = out[b].length = n;
      }
    } else {
      // Slot j of a pass is the sender's own j-th tile, or else slot j of what is coming to them, unseen. If
      // nobody put a tile of their own in a slot, nothing moves in it.
      for (let s = 0; s < 4; s++) for (let j = 0; j < 3; j++) {
        let from = s;
        do from = (from + 4 - st.dir) % 4; while (from !== s && out[from].length <= j);
        // The tile rests with the first seat that is not sending slot j on.
        if (out[s].length > j && out[from].length > j) taken[s].push(out[from][j]);
      }
    }
    this.players.forEach((pl, s) => {
      pl.hand = pl.hand.filter(id => !out[s].includes(id)).concat(taken[s]);
      pl.received = taken[s];
    });
    this.log({ t: 'passed', step: this.passStep, counts: taken.map(t => t.length) });
    if (++this.passStep < CHARLESTON.length) return;
    this.phase = 'turn';
    this.turn = this.dealer;
    this.drawn = null;
    this.log({ t: 'play', seat: this.dealer });
  }

  // Playable tiles left: Taiwanese rules keep the last 16 back.
  get wallLeft() { return this.back - this.front - this.reserve; }

  // 八仙過海 (all eight bonus tiles) or 七搶一 (seven, robbing the eighth from `from`, who pays as a discarder).
  flowerWin(seat, from) {
    if (from !== null) {
      const src = this.players[from];
      const id = src.flowers.pop();
      this.players[seat].flowers.push(id);
    }
    const score = from === null
      ? { faan: 8, limit: false, items: [{ zh: '八仙過海', en: 'All eight flowers', faan: 8 }] }
      : { faan: 8, limit: false, items: [{ zh: '七搶一', en: 'Seven flowers robbing the eighth', faan: 8 }] };
    this.settleWin(seat, from, score, null, false, true);
  }

  // Draw for `seat`: from the front normally, from the back after a kong. Bonus tiles replace from the back.
  draw(seat, fromBack) {
    const pl = this.players[seat];
    for (;;) {
      if (this.wallLeft <= 0) { this.endDraw(); return false; }
      const id = fromBack ? this.wall[--this.back] : this.wall[this.front++];
      if (!this.us && isBonus(kindOf(id))) {
        pl.flowers.push(id);
        this.log({ t: 'flower', seat, id });
        if (this.tw) {
          if (pl.flowers.length === 8) { this.flowerWin(seat, null); return false; }
          const seven = this.players.find(p => p !== pl && p.flowers.length === 7);
          if (seven) { this.flowerWin(seven.seat, seat); return false; }
        }
        fromBack = true;
        continue;
      }
      pl.hand.push(id);
      this.drawn = id;
      this.turn = seat;
      this.phase = 'turn';
      this.log({ t: 'draw', seat });
      return true;
    }
  }

  endDraw() {
    this.phase = 'over';
    this.result = { type: 'draw', payments: [0, 0, 0, 0] };
    this.log({ t: 'exhausted' });
  }

  seatInfo(seat) {
    const pl = this.players[seat];
    return { melds: pl.melds, flowers: pl.flowers.map(kindOf), seatWind: pl.wind, prevailing: this.prevailing };
  }

  // Would `seat` win with these concealed kinds? Returns the score if it reaches the minimum, else null.
  winScore(seat, concealedKinds, ctx) {
    const s = scoreHand({ ...this.seatInfo(seat), concealed: concealedKinds }, ctx, this.rules);
    if (!s || s.faan < this.rules.minFaan) return s ? { ...s, short: true } : null;
    return s;
  }

  // What the turn player may do now.
  turnOptions(seat) {
    if (this.phase !== 'turn' || seat !== this.turn) return null;
    const pl = this.players[seat];
    const kinds = pl.hand.map(kindOf);
    if (this.us) {
      // Any exposed joker, on any rack, may be taken by swapping in the tile it stands for.
      const swaps = this.players.flatMap(p => p.melds.filter(m => m.jokers > 0 && kinds.some(k => usKind(k) === m.kind))
        .map(m => ({ meld: m.id, seat: p.seat, kind: m.kind })));
      const fresh = this.drawn != null || this.swapped || this.discardCount === 0;
      return { discard: true, kongs: [], swaps, win: fresh ? scoreUS(kinds, pl.melds) : null };
    }
    const counts = countsOf(kinds);
    const kongs = [];
    const justClaimed = this.drawn == null;
    if (!justClaimed && this.wallLeft > 0) {
      for (let k = 0; k < KIND_COUNT; k++) if (counts[k] === 4) kongs.push({ kind: k, type: 'concealed' });
      for (const m of pl.melds) if (m.type === 'pung' && counts[m.kind] > 0) kongs.push({ kind: m.kind, type: 'added' });
    }
    let win = null;
    if (!justClaimed) {
      const ws = this.winScore(seat, kinds, {
        winKind: kindOf(this.drawn), selfDrawn: true, lastTile: this.wallLeft === 0, afterKong: this.afterKong,
        heavenly: seat === this.dealer && this.discardCount === 0 && !this.claimed,
        // Taiwanese 地胡: a non-dealer self-draws a win on their first draw, before any claim.
        earthly: this.tw && seat !== this.dealer && pl.discards.length === 0 && pl.melds.length === 0 && !this.claimed,
      });
      if (ws && !ws.short) win = ws;
    }
    return { discard: true, kongs, win };
  }

  // Turn actions: { type: 'discard', id } | { type: 'kong', kind } | { type: 'win' }.
  act(seat, a) {
    const opts = this.turnOptions(seat);
    if (!opts) throw new Error('not your turn');
    const pl = this.players[seat];
    if (a.type === 'win') {
      if (!opts.win) throw new Error('no win');
      return this.settleWin(seat, null, opts.win, this.drawn);
    }
    if (a.type === 'kong') {
      const k = opts.kongs.find(o => o.kind === a.kind);
      if (!k) throw new Error('no such kong');
      if (k.type === 'concealed') {
        const tiles = pl.hand.filter(id => kindOf(id) === a.kind);
        pl.hand = pl.hand.filter(id => kindOf(id) !== a.kind);
        pl.melds.push({ id: ++MELD_SEQ, type: 'kong', kind: a.kind, tiles, concealed: true, from: null });
        this.log({ t: 'kong', seat, kind: a.kind, concealed: true });
        this.afterKong = true;
        this.drawn = null;
        this.draw(seat, true);
        return;
      }
      // Added kong: others may rob it before it stands.
      const id = pl.hand.find(i => kindOf(i) === a.kind);
      pl.hand.splice(pl.hand.indexOf(id), 1);
      const meld = pl.melds.find(m => m.type === 'pung' && m.kind === a.kind);
      this.pendingKong = { seat, id, meld };
      this.drawn = null;
      this.phase = 'rob';
      this.log({ t: 'addkong', seat, kind: a.kind, id });
      if (![0, 1, 2, 3].some(s => this.claimOptions(s))) this.completeAddedKong();
      return;
    }
    if (a.type === 'swap') {
      const o = (opts.swaps || []).find(x => x.meld === a.meld);
      if (!o) throw new Error('no such joker');
      const meld = this.players[o.seat].melds.find(m => m.id === o.meld);
      const mine = pl.hand.findLast(id => usKind(kindOf(id)) === meld.kind);
      const j = meld.tiles.findIndex(id => kindOf(id) === JOKER);
      const joker = meld.tiles[j];
      meld.tiles[j] = mine;
      meld.jokers--;
      pl.hand[pl.hand.indexOf(mine)] = joker;
      if (this.drawn === mine) this.drawn = joker;
      this.swapped = true;
      this.log({ t: 'swap', seat, owner: o.seat, kind: meld.kind });
      return;
    }
    if (a.type === 'discard') {
      const i = pl.hand.indexOf(a.id);
      if (i < 0) throw new Error('tile not in hand');
      pl.hand.splice(i, 1);
      pl.discards.push(a.id);
      this.lastDiscard = { id: a.id, seat };
      this.discardCount++;
      this.drawn = null;
      this.swapped = false;
      this.afterKong = false;
      this.phase = 'claim';
      this.log({ t: 'discard', seat, id: a.id });
      if (![0, 1, 2, 3].some(s => this.claimOptions(s))) this.nextDraw();
      return;
    }
    throw new Error('unknown action ' + a.type);
  }

  completeAddedKong() {
    const { seat, id, meld } = this.pendingKong;
    meld.type = 'kong';
    meld.tiles.push(id);
    this.pendingKong = null;
    this.log({ t: 'kong', seat, kind: meld.kind, concealed: false, added: true });
    this.afterKong = true;
    this.draw(seat, true);
  }

  nextDraw() {
    const seat = (this.lastDiscard.seat + 1) % 4;
    this.lastDiscard = null;
    this.draw(seat, false);
  }

  // What `seat` may claim right now (discard claim, or robbing an added kong). null when nothing.
  claimOptions(seat) {
    if (this.phase === 'rob') {
      const pk = this.pendingKong;
      if (seat === pk.seat) return null;
      const k = kindOf(pk.id);
      const win = this.winScore(seat, [...this.players[seat].hand.map(kindOf), k], {
        winKind: k, selfDrawn: false, robbing: true, lastTile: false,
      });
      return win && !win.short ? { win, pung: false, kong: false, chows: [] } : null;
    }
    if (this.phase !== 'claim' || !this.lastDiscard || seat === this.lastDiscard.seat) return null;
    const pl = this.players[seat];
    const k = kindOf(this.lastDiscard.id);
    const kinds = pl.hand.map(kindOf);
    if (this.us) {
      // A discarded joker is dead. Any seat may call for a pung or larger; singles and pairs only to win.
      if (k === JOKER) return null;
      const uwin = scoreUS([...kinds, k], pl.melds);
      const expose = uwin || this.wallLeft <= 0 ? [] : exposures(kinds, pl.melds, usKind(k));
      return uwin || expose.length ? { win: uwin, expose, pung: false, kong: false, chows: [] } : null;
    }
    const counts = countsOf(kinds);
    const win = this.winScore(seat, [...kinds, k], {
      winKind: k, selfDrawn: false, lastTile: this.wallLeft === 0,
      earthly: !this.tw && seat !== this.dealer && this.discardCount === 1 && !this.claimed && this.lastDiscard.seat === this.dealer,
    });
    const o = { win: win && !win.short ? win : null, pung: false, kong: false, chows: [] };
    if (this.wallLeft > 0) {
      o.pung = counts[k] >= 2;
      o.kong = counts[k] >= 3;
      if (seat === (this.lastDiscard.seat + 1) % 4 && isSuited(k)) {
        const r = rankOf(k);
        for (const start of [k - 2, k - 1, k]) {
          const sr = r - (k - start);
          if (sr < 1 || sr > 7) continue;
          const need = [start, start + 1, start + 2].filter(x => x !== k);
          if (need.every(x => counts[x] > 0)) o.chows.push(start);
        }
      }
    }
    return o.win || o.pung || o.kong || o.chows.length ? o : null;
  }

  // responses[seat] = null (pass) | { type: 'win' } | { type: 'expose', n } (American) | { type: 'kong' } | { type: 'pung' } | { type: 'chow', start }
  resolveClaims(responses) {
    if (this.phase !== 'claim' && this.phase !== 'rob') throw new Error('no claim pending');
    const from = this.phase === 'rob' ? this.pendingKong.seat : this.lastDiscard.seat;
    const order = [1, 2, 3].map(i => (from + i) % 4);
    const valid = s => {
      const r = responses[s];
      if (!r) return null;
      const o = this.claimOptions(s);
      if (!o) return null;
      if (r.type === 'win' && o.win) return r;
      if (r.type === 'expose' && o.expose?.some(e => e.n === r.n)) return r;
      if (r.type === 'kong' && o.kong) return r;
      if (r.type === 'pung' && o.pung) return r;
      if (r.type === 'chow' && o.chows.includes(r.start)) return r;
      return null;
    };
    // Priority: win (nearest seat after the discarder takes it: head bump) > pung/kong > chow.
    const winner = order.find(s => valid(s)?.type === 'win');
    if (winner !== undefined) {
      const o = this.claimOptions(winner);
      if (this.phase === 'rob') {
        const id = this.pendingKong.id;
        this.pendingKong = null;
        return this.settleWin(winner, from, o.win, id, true);
      }
      const id = this.lastDiscard.id;
      this.players[from].discards.pop();
      return this.settleWin(winner, from, o.win, id);
    }
    if (this.phase === 'rob') return this.completeAddedKong();
    const id = this.lastDiscard.id;
    const k = kindOf(id);
    const pk = order.find(s => ['pung', 'kong', 'expose'].includes(valid(s)?.type));
    const ch = order.find(s => valid(s)?.type === 'chow');
    const claimer = pk !== undefined ? pk : ch;
    if (claimer === undefined) return this.nextDraw();
    const r = valid(claimer);
    const pl = this.players[claimer];
    this.players[from].discards.pop();
    this.claimed = true;
    if (r.type === 'expose') {
      const kind = usKind(k);
      const naturals = pl.hand.filter(i => usKind(kindOf(i)) === kind).slice(0, r.n - 1);
      const jokers = pl.hand.filter(i => kindOf(i) === JOKER).slice(0, r.n - 1 - naturals.length);
      pl.hand = pl.hand.filter(i => !naturals.includes(i) && !jokers.includes(i));
      const type = GROUP_EN[r.n];
      pl.melds.push({ id: ++MELD_SEQ, type, kind, tiles: [...naturals, id, ...jokers], jokers: jokers.length, concealed: false, from, claimedId: id });
      this.log({ t: type, seat: claimer, from, kind, id });
      this.lastDiscard = null;
      this.turn = claimer;
      this.drawn = null;
      this.phase = 'turn';
      return;
    }
    let take;
    if (r.type === 'chow') take = [r.start, r.start + 1, r.start + 2].filter(x => x !== k).map(x => pl.hand.find(i => kindOf(i) === x));
    else take = pl.hand.filter(i => kindOf(i) === k).slice(0, r.type === 'kong' ? 3 : 2);
    pl.hand = pl.hand.filter(i => !take.includes(i));
    const tiles = r.type === 'chow' ? [...take, id].sort((a, b) => kindOf(a) - kindOf(b)) : [...take, id];
    pl.melds.push({ id: ++MELD_SEQ, type: r.type, kind: r.type === 'chow' ? r.start : k, tiles, concealed: false, from, claimedId: id });
    this.log({ t: r.type, seat: claimer, from, kind: k, id });
    this.lastDiscard = null;
    this.turn = claimer;
    if (r.type === 'kong') { this.afterKong = true; this.drawn = null; this.draw(claimer, true); return; }
    this.drawn = null;
    this.afterKong = false;
    this.phase = 'turn';
  }

  settleWin(seat, from, score, winId, robbed, flowers) {
    const pl = this.players[seat];
    if (from !== null && winId != null && !pl.hand.includes(winId)) pl.hand.push(winId);
    if (this.tw) {
      // The discarder pays alone; on a self-draw all three pay. Each payment is base + 20 a tai, and any
      // payment the dealer makes or receives carries 1 dealer tai plus 2 for each consecutive deal.
      const dealerTai = 1 + 2 * this.streak;
      const payments = [0, 0, 0, 0], bills = [null, null, null, null];
      for (let s = 0; s < 4; s++) {
        if (s === seat || (from !== null && s !== from)) continue;
        const tai = score.faan + (s === this.dealer || seat === this.dealer ? dealerTai : 0);
        const pay = TW_BASE + TW_PER_TAI * tai;
        bills[s] = tai;
        payments[s] -= pay;
        payments[seat] += pay;
      }
      this.phase = 'over';
      this.result = { type: 'win', winner: seat, from, winId, score, points: null, payments, bills, dealerTai, streak: this.streak, robbed: !!robbed, flowers: !!flowers };
      this.log({ t: 'win', seat, from, faan: score.faan });
      return;
    }
    if (this.us) {
      // The discarder pays double and the others single; when the winner drew the tile, all three pay double.
      const payments = [0, 0, 0, 0];
      for (let s = 0; s < 4; s++) {
        if (s === seat) continue;
        const pay = score.faan * (from === null || s === from ? 2 : 1);
        payments[s] -= pay;
        payments[seat] += pay;
      }
      this.phase = 'over';
      this.result = { type: 'win', winner: seat, from, winId, score, points: null, payments, robbed: false };
      this.log({ t: 'win', seat, from, faan: score.faan });
      return;
    }
    const pts = pointsFor(score.faan, this.rules.cap);
    const payments = [0, 0, 0, 0];
    // Half-gun (半銃): a discarder pays the full amount and the other two half; on a self-draw all three pay full.
    for (let s = 0; s < 4; s++) {
      if (s === seat) continue;
      const pay = from === null ? pts : (s === from ? pts : pts / 2);
      payments[s] -= pay;
      payments[seat] += pay;
    }
    this.phase = 'over';
    this.result = { type: 'win', winner: seat, from, winId, score, points: pts, payments, robbed: !!robbed };
    this.log({ t: 'win', seat, from, faan: score.faan });
  }

  // What `seat` may see. Opponents' concealed tiles are counts only; concealed kongs show two ends face down.
  view(seat) {
    const over = this.phase === 'over';
    const players = this.players.map(pl => ({
      seat: pl.seat, wind: pl.wind,
      handCount: pl.hand.length,
      hand: pl.seat === seat || over ? sortIds(pl.hand, pl.seat === this.turn ? this.drawn : null) : null,
      melds: pl.melds.map(m => ({
        id: m.id, type: m.type, kind: m.kind, concealed: m.concealed, from: m.from, claimedId: m.claimedId ?? null, ...(this.us ? { jokers: m.jokers } : {}),
        tiles: m.concealed && !over && pl.seat !== seat ? m.tiles.map((t, i) => (i === 1 || i === 2 ? t : null)) : m.tiles,
      })),
      flowers: pl.flowers.slice(),
      discards: pl.discards.slice(),
    }));
    // A hidden tile's id would give away its kind, so opponents' concealed hands carry no ids.
    return {
      seat, phase: this.phase, turn: this.turn, dealer: this.dealer, prevailing: this.prevailing, handNo: this.handNo, streak: this.streak,
      rules: this.rules, players, wallLeft: this.wallLeft, front: this.front, back: this.back, wallBreak: this.wallBreak,
      drawn: this.turn === seat ? this.drawn : null,
      lastDiscard: this.lastDiscard,
      ...(this.us ? { passStep: this.phase === 'charleston' ? this.passStep : null, received: this.players[seat].received || [] } : {}),
      pendingKong: this.pendingKong ? { seat: this.pendingKong.seat, id: this.pendingKong.id } : null,
      events: this.events.slice(-12),
      result: this.result,
    };
  }
}

export function sortIds(ids, drawn) {
  const rest = ids.filter(i => i !== drawn).sort((a, b) => kindOf(a) - kindOf(b) || a - b);
  return drawn != null && ids.includes(drawn) ? [...rest, drawn] : rest;
}

// ---------- a match: hands, dealer rotation, scores ----------

export class Match {
  // opts: { rules, seed, length: 'east' (one wind round) | 'full' (four wind rounds) }
  constructor(opts = {}) {
    this.rules = { ...DEFAULT_RULES, ...(opts.rules || {}) };
    this.rng = makeRng(opts.seed ?? (Math.random() * 2 ** 32));
    this.scores = [0, 0, 0, 0];
    this.prevailing = 0;
    this.firstDealer = opts.firstDealer ?? Math.floor(this.rng() * 4);
    this.dealer = this.firstDealer;
    this.passes = 0;            // dealer changes within this prevailing wind
    this.streak = 0;            // consecutive extra deals by the current dealer
    this.handNo = 0;
    this.history = [];
    this.over = false;
    this.hand = null;
  }

  newHand() {
    this.handNo++;
    this.hand = new Hand({ rules: this.rules, dealer: this.dealer, prevailing: this.prevailing, handNo: this.handNo, streak: this.streak, seed: Math.floor(this.rng() * 2 ** 32) });
    this.hand.start();
    return this.hand;
  }

  // Apply the finished hand: pay, then the dealer stays on a dealer win or a drawn hand, else passes on.
  finishHand() {
    const h = this.hand;
    const r = h.result;
    for (let s = 0; s < 4; s++) this.scores[s] += r.payments[s];
    this.history.push({ handNo: h.handNo, dealer: h.dealer, prevailing: h.prevailing, type: r.type, winner: r.winner, from: r.from, faan: r.score?.faan, payments: r.payments.slice() });
    // American play passes the deal after every hand.
    const stays = !h.us && (r.type === 'draw' || r.winner === h.dealer);
    this.streak = stays ? this.streak + 1 : 0;
    if (!stays) {
      this.dealer = (this.dealer + 1) % 4;
      this.passes++;
      if (this.passes === 4) {
        this.passes = 0;
        this.prevailing++;
        const rounds = this.rules.length === 'full' ? 4 : 1;
        if (this.prevailing >= rounds) this.over = true;
      }
    }
    // Guard against an endless East round: at most 16 hands per wind round.
    if (!this.over && this.history.filter(x => x.prevailing === this.prevailing).length >= 16) {
      this.passes = 0; this.prevailing++;
      if (this.prevailing >= (this.rules.length === 'full' ? 4 : 1)) this.over = true;
    }
    return { stays, over: this.over };
  }
}
