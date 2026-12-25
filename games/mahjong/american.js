// American mahjong: the House Card (the list of hands that can win), matching a hand against it, and scoring.
// Plain data and functions, no DOM; rules.js runs the play and imports this file, never the other way round.
//
// The card is this game's own. The National Mah Jongg League sells its card, so none of its text is used here;
// short number patterns may still coincide with ones the League has printed.
//
// Kinds are those of rules.js, with every flower and season counted as one kind (FLOWER) and jokers as JOKER.

export const FLOWER = 34, JOKER = 42;
export const usKind = k => (k >= 34 && k < 42 ? FLOWER : k);
export const GROUP_EN = { 3: 'pung', 4: 'kong', 5: 'quint', 6: 'sextet' };
const DRAGON_OF = [31, 33, 32];            // characters (craks) go with red, dots with white, bamboo with green
const HONOR = { E: 27, S: 28, W: 29, N: 30, R: 31, G: 32, 0: 33 };

export function usName(k) {
  if (k < 27) return (k % 9) + 1 + ' ' + ['crak', 'dot', 'bam'][Math.floor(k / 9)];
  if (k < 31) return ['East', 'South', 'West', 'North'][k - 27];
  if (k < 34) return ['red dragon', 'green dragon', 'soap (white dragon)'][k - 31];
  return k === JOKER ? 'joker' : 'flower';
}
export function usShort(k) {
  if (k < 27) return (k % 9) + 1 + ' ' + ['crak', 'dot', 'bam'][Math.floor(k / 9)];
  if (k < 31) return 'ESWN'[k - 27];
  if (k < 34) return ['red', 'green', 'soap'][k - 31];
  return k === JOKER ? 'joker' : 'flower';
}

// A pattern is groups split by spaces. Each group repeats one symbol, then names its suit:
//   digits 1-9 and D (the dragon of that suit) take a suit letter a, b or c: different letters, different suits;
//   F flower, E S W N winds, R G dragons and 0 (the white dragon, "soap") take none.
// `any` slides every digit: '111a 222a' with any covers 111 222 up to 888 999.
// Groups of three or more may hold jokers; singles and pairs may not. `c` marks a concealed hand.
export const CARD = [
  { name: '2027', hands: [
    { p: ['FFFF 2a 0 2a 7a 222b 777b'], v: 30 },
    { p: ['222a 0000 222b 7777c'], v: 25 },
    { p: ['FF 2a 0 2a 7a 2b 0 2b 7b 7777c'], v: 40 },
  ] },
  { name: 'Evens', hands: [
    { p: ['222a 444a 6666a 8888a', '222a 444a 6666b 8888b'], v: 25, note: 'one or two suits' },
    { p: ['FFFF 22a 44a 66a 8888b'], v: 30 },
    { p: ['22a 444a 44b 666b 8888c'], v: 30 },
    { p: ['FF 2222a 8888a DDDDa', 'FF 4444a 6666a DDDDa'], v: 25, note: '2s and 8s, or 4s and 6s' },
    { p: ['FF 222a 44a 666a 88a 88b'], v: 35, c: true },
  ] },
  { name: 'Odds', hands: [
    { p: ['111a 33a 555b 77b 9999c'], v: 30 },
    { p: ['FFFF 1111a 5555a 99a', 'FFFF 1111a 5555b 99c'], v: 25, note: 'one or three suits' },
    { p: ['1111a 555a 555b 9999b'], v: 25 },
    { p: ['FF 3333a 5555b 7777c'], v: 25 },
    { p: ['FFF 1a 3a 5a 7a 9a 111b 999b'], v: 35 },
  ] },
  { name: 'Threes', hands: [
    { p: ['333a 6666a 6666b 999b'], v: 25 },
    { p: ['FF 3333a 6666b 9999c'], v: 25 },
    { p: ['3a 6a 9a 3b 6b 9b 3333c 9999c'], v: 35 },
    { p: ['33a 666a 99a 333b 9999b'], v: 30 },
  ] },
  { name: 'Runs', note: 'any numbers in a row', any: true, hands: [
    { p: ['111a 22a 333a 44a 5555a'], v: 30 },
    { p: ['111a 222a 3333a 4444a', '111a 222a 3333b 4444b'], v: 25, note: 'one or two suits' },
    { p: ['FFFF 1111a 22b 3333c'], v: 25 },
    { p: ['FF 1111a 2222a DDDDa'], v: 25 },
    { p: ['FF 1a 2a 3a 4a 5555b 5555c'], v: 30 },
    { p: ['111a 222a 11b 22b 3333c'], v: 30 },
    { p: ['111a 222b 333c 444a 55b'], v: 35, c: true },
  ] },
  { name: 'Same number', note: 'any one number', any: true, hands: [
    { p: ['FF 1111a 1111b 1111c'], v: 25 },
    { p: ['1111a DDDa 1111b DDDb'], v: 30 },
    { p: ['111a DDa 111b DDb 1111c'], v: 30 },
    { p: ['FFFFFF 1111a 1111b'], v: 35 },
  ] },
  { name: 'Winds and dragons', note: '1s stand for any one number', any: true, hands: [
    { p: ['NNN EEEE WWWW SSS'], v: 25 },
    { p: ['FFFF RRR GGG 0000'], v: 30 },
    { p: ['FFF N E W S 111a DDDDa'], v: 35 },
    { p: ['NNN SSS 1111a 1111b', 'EEE WWW 1111a 1111b'], v: 25, note: 'north and south, or east and west' },
    { p: ['NN EE WW SS RRR GGG', 'NN EE WW SS RRR 000', 'NN EE WW SS GGG 000'], v: 35, note: 'any two dragons' },
  ] },
  { name: 'Quints', note: 'five alike, so at least one joker', any: true, hands: [
    { p: ['11111a 2222b 33333c'], v: 45, note: 'any run' },
    { p: ['FF 1111a 11111b DDDa'], v: 40, note: 'any one number' },
    { p: ['EEEEE 11111a DDDDa', 'SSSSS 11111a DDDDa', 'WWWWW 11111a DDDDa', 'NNNNN 11111a DDDDa'], v: 45, note: 'any wind, any one number' },
  ] },
  { name: 'Singles and pairs', note: 'no jokers', single: true, hands: [
    { p: ['11a 22a 33a 44a 55a 66a 77a'], v: 50, c: true, any: true, note: 'any seven in a row' },
    { p: ['FF 11a 33a 55a 77a 99a DDa'], v: 50, c: true },
    { p: ['NN EE WW SS 11a 11b 11c'], v: 50, c: true, any: true, note: 'any one number' },
    { p: ['FF 33a 66a 99a 33b 66b 99b'], v: 50, c: true },
    { p: ['FF 2a 0 2a 7a 2b 0 2b 7b 2c 0 2c 7c'], v: 75, c: true },
  ] },
];

// A group as written: { sym, n, suit }.
export const parsePattern = p => p.split(' ').map(tok => {
  const suit = 'abc'.indexOf(tok.at(-1));
  const body = suit < 0 ? tok : tok.slice(0, -1);
  return { sym: body[0], n: body.length, suit };
});

// Every hand on the card, flat, and every concrete set of tiles that makes one.
export const HANDS = [];
export const TARGETS = [];
const SUIT_ORDERS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

function makeTarget(hand, groups) {
  // small: tiles wanted as singles and pairs (naturals only); big: tiles wanted in groups of three or more.
  const kinds = [], small = [], big = [];
  for (const g of groups) {
    let i = kinds.indexOf(g.kind);
    if (i < 0) { i = kinds.push(g.kind) - 1; small.push(0); big.push(0); }
    if (g.n >= 3) big[i] += g.n; else small[i] += g.n;
  }
  return { hand, groups, kinds, small, big };
}

for (const sec of CARD) {
  sec.hands.forEach((h, i) => {
    const hand = { id: HANDS.length, section: sec.name, no: i + 1, value: h.v, concealed: !!h.c, single: !!sec.single, patterns: h.p, note: h.note || '' };
    h.hand = hand;
    HANDS.push(hand);
    const seen = new Set();
    for (const p of h.p) {
      const gs = parsePattern(p);
      const top = Math.max(0, ...gs.map(g => +g.sym || 0));
      const slides = top && (h.any ?? sec.any) ? 9 - top : 0;
      for (let d = 0; d <= slides; d++) for (const order of SUIT_ORDERS) {
        const groups = gs.map(g => ({
          n: g.n,
          kind: g.sym === 'F' ? FLOWER : g.sym === 'D' ? DRAGON_OF[order[g.suit]]
            : g.suit < 0 ? HONOR[g.sym] : order[g.suit] * 9 + +g.sym - 1 + d,
        }));
        const key = groups.map(g => g.kind + 'x' + g.n).sort().join();
        if (seen.has(key)) continue;
        seen.add(key);
        TARGETS.push(makeTarget(hand, groups));
      }
    }
  });
}

export function usCounts(kinds) {
  const c = new Array(35).fill(0);
  let jokers = 0;
  for (const k of kinds) { if (k === JOKER) jokers++; else c[usKind(k)]++; }
  return { c, jokers };
}

// The targets still open to a hand with these exposures, each with the exposed groups taken out.
// An exposure must match a group in kind and size, and a concealed hand allows none.
const fitCache = new Map();
export function fitting(melds) {
  if (!melds.length) return TARGETS;
  const key = melds.map(m => m.kind + 'x' + m.tiles.length).sort().join();
  if (fitCache.has(key)) return fitCache.get(key);
  const out = [];
  for (const t of TARGETS) {
    if (t.hand.concealed) continue;
    const left = t.groups.slice();
    const fits = melds.every(m => {
      const i = left.findIndex(g => g.kind === m.kind && g.n === m.tiles.length);
      if (i < 0) return false;
      left.splice(i, 1);
      return true;
    });
    if (fits) out.push({ ...makeTarget(t.hand, left), full: t });
  }
  if (fitCache.size > 4000) fitCache.clear();
  fitCache.set(key, out);
  return out;
}

// Tiles still missing for target t: jokers fill groups of three or more, never singles or pairs.
export function missing(t, c, jokers) {
  let small = 0, big = 0;
  for (let i = 0; i < t.kinds.length; i++) {
    const have = c[t.kinds[i]], s = t.small[i];
    if (have < s) { small += s - have; big += t.big[i]; }
    else if (have - s < t.big[i]) big += t.big[i] - (have - s);
  }
  return small + Math.max(0, big - jokers);
}

// The best-paying hand these 14 tiles make, or null. `kinds` are the unexposed tiles, the winning one included.
export function scoreUS(kinds, melds) {
  const { c, jokers } = usCounts(kinds);
  if (kinds.length + melds.reduce((a, m) => a + m.tiles.length, 0) !== 14) return null;
  let best = null;
  for (const t of fitting(melds)) {
    if (missing(t, c, jokers) === 0 && (!best || t.hand.value > best.hand.value)) best = t;
  }
  if (!best) return null;
  const h = best.hand;
  const clean = jokers === 0 && !melds.some(m => m.jokers > 0);
  const items = [{ zh: '', en: `${h.section}, hand ${h.no}`, faan: h.value }];
  if (clean && !h.single) items.push({ zh: '', en: 'No jokers', faan: '×2' });
  return { faan: h.value * (clean && !h.single ? 2 : 1), limit: false, items, hand: h.id, groups: arrange(best, kinds, melds) };
}

// Lay a hand out as target t is written: one list of kinds per group, null where a tile is missing.
export function arrange(t, kinds, melds) {
  const { c, jokers } = usCounts(kinds);
  const full = t.full || t;
  const out = full.groups.map(g => ({ kind: g.kind, tiles: null, n: g.n }));
  for (const m of melds) {
    const g = out.find(o => !o.tiles && o.kind === m.kind && o.n === m.tiles.length);
    if (g) { g.tiles = new Array(g.n - m.jokers).fill(g.kind).concat(new Array(m.jokers).fill(JOKER)); g.exposed = true; }
  }
  const take = g => { g.tiles = []; while (g.tiles.length < g.n) { if (c[g.kind] > 0) { c[g.kind]--; g.tiles.push(g.kind); } else g.tiles.push(null); } };
  out.filter(g => !g.tiles && g.n < 3).forEach(take);
  out.filter(g => !g.tiles).forEach(take);
  let j = jokers;
  for (const g of out) if (g.n >= 3 && !g.exposed) g.tiles = g.tiles.map(k => (k == null && j > 0 ? (j--, JOKER) : k));
  return out.map(({ kind, tiles, exposed }) => ({ kind, tiles, exposed: !!exposed }));
}

// Group sizes `kinds` could expose with a discarded k, keeping at least one hand on the card possible.
export function exposures(kinds, melds, k) {
  if (k === JOKER) return [];
  const { c, jokers } = usCounts(kinds);
  const out = [];
  for (let n = 3; n <= 6; n++) {
    const natural = Math.min(c[k], n - 1), wild = n - 1 - natural;
    if (wild > jokers) break;
    if (fitting([...melds, { kind: k, tiles: new Array(n) }]).length) out.push({ n, jokers: wild });
  }
  return out;
}
