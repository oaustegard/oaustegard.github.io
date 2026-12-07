// Shimmer (minishlab/shimmer) query side, ported to dependency-free browser JavaScript.
//
//   import { loadShimmer } from './shimmer.js';
//   const shimmer = await loadShimmer();                 // ./model/ next to this file
//   shimmer.tokenize('Hello, wörld');                    // -> [token ids]
//   shimmer.encodeQuery('sparse retrieval retrieval');   // -> Map<token id, query weight>
//   shimmer.tokens[id];                                  // -> token string
//
// The reference is model2vec 0.12.1, SparseStaticModel.tokenize / encode_query. Its tokenizer is a
// WordPiece over BertNormalizer + BertPreTokenizer; this file reproduces it step by step:
//
//   1. cut the text to its first maxLength * medianTokenLength characters (code points);
//   2. a literal "[UNK]" in the text is the unk token, and it splits the text there;
//   3. clean_text: drop NUL, U+FFFD and the control, format and private-use characters; every
//      White_Space character becomes a space;
//   4. handle_chinese_chars: pad each CJK ideograph (HF's ranges) with spaces;
//   5. strip_accents (null, so it follows lowercase = true): NFD, then drop nonspacing marks;
//   6. lowercase, one code point at a time (no final-sigma context, as Rust's char::to_lowercase);
//   7. BertPreTokenizer: split on White_Space, then isolate each punctuation character: the ASCII
//      punctuation (symbols like $+<=>^`|~ included) and Unicode category P;
//   8. WordPiece, greedy longest match over code points, "##" for continuations; a word longer than
//      maxInputChars, or one with no match, is the unk token;
//   9. keep the first maxLength ids, then drop the unk token.
//
// Unicode classes (steps 3, 5 and 7) come from model/charclass.json, not from \p{...}: the reference
// tokenizer carries general-category tables from about Unicode 8, so a character added or reclassified
// since then (U+2E55, new combining marks, ...) is an ordinary letter to it, and an unassigned code
// point is not dropped. export_model.py probes every code point against the reference and freezes
// the result, which is also why the answer does not depend on the engine's Unicode version. Only NFD
// and toLowerCase come from the engine.
//
// A query is then the token counts c_t -> sqrt(c_t) * w_t, where w_t = diag(t) ** norm_coefficient is
// stored in model/qweights.bin (see model/meta.json for the encoding).

const UNK_LITERAL = '[UNK]';
const PLAIN = 0;
const VANISH = 1;
const PUNCT = 2;
const SPACE = 3;

function inRanges(flat, cp) {
  let lo = 0;
  let hi = flat.length / 2 - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cp < flat[2 * mid]) hi = mid - 1;
    else if (cp > flat[2 * mid + 1]) lo = mid + 1;
    else return true;
  }
  return false;
}

/** Steps 3 to 7 over the frozen classes of charclass.json. */
export function makeUnicode(charclass) {
  const vanish = Int32Array.from(charclass.vanish);
  const punct = Int32Array.from(charclass.punct);
  const space = Int32Array.from(charclass.space);
  const cjk = Int32Array.from(charclass.cjk);

  const ascii = new Uint8Array(128);
  for (let cp = 0; cp < 128; cp++) {
    ascii[cp] = inRanges(vanish, cp) ? VANISH : inRanges(space, cp) ? SPACE : inRanges(punct, cp) ? PUNCT : PLAIN;
  }
  // A lone surrogate (Cs) is dropped like the other control characters; the reference never sees one,
  // because a Python str cannot hold it and the Rust side would read it as U+FFFD, which is dropped.
  const classOf = (cp) =>
    cp < 128 ? ascii[cp]
    : cp >= 0xd800 && cp <= 0xdfff ? VANISH
    : inRanges(vanish, cp) ? VANISH
    : inRanges(space, cp) ? SPACE
    : inRanges(punct, cp) ? PUNCT
    : PLAIN;
  const lower = (s) => (/^[\x00-\x7f]*$/.test(s) ? s.toLowerCase() : Array.from(s, (c) => c.toLowerCase()).join(''));

  /** BertNormalizer(clean_text, handle_chinese_chars, strip_accents=null, lowercase=true). */
  function normalize(text) {
    let s = '';
    for (const ch of text) {
      const cp = ch.codePointAt(0);
      const kind = classOf(cp);
      if (kind === VANISH) continue;
      if (kind === SPACE) s += ' ';
      else if (cp >= 0x3400 && inRanges(cjk, cp)) s += ` ${ch} `;
      else s += ch;
    }
    let out = '';
    for (const ch of s.normalize('NFD')) if (classOf(ch.codePointAt(0)) !== VANISH) out += ch;
    return lower(out);
  }

  /** BertPreTokenizer: split on whitespace, isolate punctuation. */
  function preTokenize(normalized) {
    const words = [];
    let word = '';
    for (const ch of normalized) {
      const kind = classOf(ch.codePointAt(0));
      if (kind === PLAIN) {
        word += ch;
        continue;
      }
      if (word) words.push(word);
      word = '';
      if (kind === PUNCT) words.push(ch);
    }
    if (word) words.push(word);
    return words;
  }

  return { normalize, preTokenize, classOf };
}

/** Code-point-aware prefix of `text`, `n` characters long. */
function firstChars(text, n) {
  if (text.length <= n) return text; // at most n UTF-16 units, so at most n code points
  let i = 0;
  for (let k = 0; k < n && i < text.length; k++) i += text.codePointAt(i) > 0xffff ? 2 : 1;
  return text.slice(0, i);
}

function medianLength(tokens) {
  const lens = tokens.map((t) => Array.from(t).length).sort((a, b) => a - b);
  const mid = lens.length >> 1;
  return lens.length % 2 ? lens[mid] : Math.floor((lens[mid - 1] + lens[mid]) / 2);
}

function toBytes(buf) {
  if (typeof buf === 'string') throw new TypeError('loader must return bytes, not a string');
  if (buf instanceof ArrayBuffer) return new Uint8Array(buf);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/** Decode the query weights stored in qweights.bin into a Float32Array. */
export function decodeWeights(bytes, spec) {
  const n = spec.count;
  const out = new Float32Array(n);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (spec.encoding === 'float32') {
    for (let i = 0; i < n; i++) out[i] = view.getFloat32(i * 4, true);
  } else if (spec.encoding === 'float16') {
    for (let i = 0; i < n; i++) {
      const h = view.getUint16(i * 2, true);
      const sign = h & 0x8000 ? -1 : 1;
      const exp = (h >> 10) & 0x1f;
      const frac = h & 0x3ff;
      out[i] =
        exp === 0 ? sign * 2 ** -14 * (frac / 1024)
        : exp === 31 ? (frac ? NaN : sign * Infinity)
        : sign * 2 ** (exp - 15) * (1 + frac / 1024);
    }
  } else if (spec.encoding === 'uint8-log') {
    // w = exp(ln_min + q * ln_step)
    for (let i = 0; i < n; i++) out[i] = Math.exp(spec.scale.ln_min + bytes[i] * spec.scale.ln_step);
  } else {
    throw new Error(`unknown qweights encoding: ${spec.encoding}`);
  }
  return out;
}

/** Default byte loader: fetch, or node:fs for file: URLs (which fetch refuses in Node). */
async function defaultLoader(url) {
  if (url.protocol === 'file:' && typeof process !== 'undefined' && process.versions?.node) {
    const [{ readFile }, { fileURLToPath }] = await Promise.all([import('node:fs/promises'), import('node:url')]);
    return readFile(fileURLToPath(url));
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`shimmer: GET ${url} -> ${res.status}`);
  return res.arrayBuffer();
}

/**
 * Load the model and return { tokenize, encodeQuery, tokens, meta, queryWeights, normalize, preTokenize }.
 *
 * @param baseUrl  directory holding meta.json, vocab.txt, qweights.bin and charclass.json: a URL or a
 *                 string, default `./model/` next to this file.
 * @param options  { loader: async (URL) => ArrayBuffer | Uint8Array } supplies the bytes yourself;
 *                 { tokens: string[], queryWeights: Float64Array|Float32Array } override vocab.txt and qweights.bin.
 */
export async function loadShimmer(baseUrl = new URL('./model/', import.meta.url), options = {}) {
  const loader = options.loader ?? defaultLoader;
  let base = String(baseUrl);
  if (!base.endsWith('/')) base += '/';
  const root = new URL(base, globalThis.location?.href ?? import.meta.url);
  const get = async (name) => toBytes(await loader(new URL(name, root)));
  const decoder = new TextDecoder('utf-8', { fatal: true });

  const meta = JSON.parse(decoder.decode(await get('meta.json')));
  if (meta.format !== 1) throw new Error(`shimmer: unsupported model format ${meta.format}`);
  // options.tokens / options.queryWeights replace vocab.txt and qweights.bin: search.js passes the search
  // index's own vocabulary and diag-derived weights, so the index and the runtime always agree.
  const [vocabBytes, weightBytes, classBytes] = await Promise.all([
    options.tokens ? null : get(meta.vocab.file),
    options.queryWeights ? null : get(meta.qweights.file),
    get(meta.charclass.file),
  ]);

  let tokens = options.tokens;
  if (!tokens) {
    const lines = decoder.decode(vocabBytes).split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    tokens = lines;
    if (tokens.length !== meta.vocab.size) {
      throw new Error(`shimmer: vocab.txt has ${tokens.length} tokens, meta.json says ${meta.vocab.size}`);
    }
  }
  let queryWeights = options.queryWeights;
  if (!queryWeights) {
    if (weightBytes.byteLength !== meta.qweights.bytes || meta.qweights.count !== tokens.length) {
      throw new Error('shimmer: qweights.bin does not match meta.json');
    }
    queryWeights = decodeWeights(weightBytes, meta.qweights);
  } else if (queryWeights.length !== tokens.length) {
    throw new Error('shimmer: queryWeights and tokens differ in length');
  }
  const { normalize, preTokenize } = makeUnicode(JSON.parse(decoder.decode(classBytes)));

  const tk = meta.tokenizer;
  const prefix = tk.continuing_subword_prefix;
  const maxWordChars = tk.max_input_chars_per_word;
  const defaultMaxLength = tk.max_length;
  const medianTokenLength = tk.median_token_length ?? medianLength(tokens);
  const unkId = tk.unk_id;
  const vocab = new Map();
  tokens.forEach((t, i) => vocab.set(t, i));

  /** Step 8 for one word: its ids, or [unkId]. */
  function wordPiece(word) {
    const chars = Array.from(word);
    if (chars.length > maxWordChars) return [unkId];
    const ids = [];
    let start = 0;
    while (start < chars.length) {
      let end = chars.length;
      let id;
      while (start < end) {
        const piece = chars.slice(start, end).join('');
        id = vocab.get(start > 0 ? prefix + piece : piece);
        if (id !== undefined) break;
        end--;
      }
      if (id === undefined) return [unkId];
      ids.push(id);
      start = end;
    }
    return ids;
  }

  /** Token ids of `text`, as model2vec's SparseStaticModel.tokenize returns them. */
  function tokenize(text, { maxLength = defaultMaxLength } = {}) {
    if (typeof text !== 'string') throw new TypeError('shimmer.tokenize: text must be a string');
    const limit = maxLength == null ? Infinity : maxLength;
    if (limit !== Infinity) text = firstChars(text, limit * medianTokenLength);
    const ids = [];
    const segments = text.split(UNK_LITERAL);
    for (let i = 0; i < segments.length && ids.length < limit; i++) {
      if (i > 0) ids.push(unkId);
      for (const word of preTokenize(normalize(segments[i]))) {
        for (const id of wordPiece(word)) ids.push(id);
        if (ids.length >= limit) break;
      }
    }
    // The unk token counts toward the limit; it is dropped only afterwards.
    return (ids.length > limit ? ids.slice(0, limit) : ids).filter((id) => id !== unkId);
  }

  /** Map<token id, sqrt(count) * query weight>, ascending by id. */
  function encodeQuery(text, options) {
    const counts = new Map();
    for (const id of tokenize(text, options)) counts.set(id, (counts.get(id) ?? 0) + 1);
    const out = new Map();
    for (const id of [...counts.keys()].sort((a, b) => a - b)) {
      const weight = Math.sqrt(counts.get(id)) * queryWeights[id];
      if (weight !== 0) out.set(id, weight);
    }
    return out;
  }

  return { tokenize, encodeQuery, tokens, meta, queryWeights, normalize, preTokenize };
}
