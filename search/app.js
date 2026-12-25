// austegard.com search page: the UI over search.js (Shimmer static index) and the optional label catalog.
// See scripts/site-search/ for the index builder and scripts/site-search/tests/page_e2e.mjs for the browser test.

import { createSearch } from './search.js';

const BUILD = '2026-12-25-1';
const DEFAULT_INDEX = 'https://raw.githubusercontent.com/oaustegard/oaustegard.github.io/site-search-data/';
const PAGE = 20;
const REPO_TOP = 10; // repos listed under "GitHub repos" before the "more" button
const PAUSE_MS = 150;

// Score multipliers by document kind. Repo markdown (changelogs, templates, reference files: kind "doc") and the
// listing pages that repeat every tool's blurb (kind "page") otherwise crowd out the posts, tools and experiments
// they point to. On the 450 site queries against the full index: MRR@10 0.625 -> 0.633, nav 0.867 -> 0.878,
// reworded 0.067 -> 0.083, free 0.941 -> 0.937 (2026-12-07).
const KIND_PRIOR = { doc: 0.85, skill: 0.9, experiment: 0.95, page: 0.85 };
const params = new URLSearchParams(location.search);
const indexBase = params.get('index') || DEFAULT_INDEX;
const t0 = performance.now();
const Relay = globalThis.Relay;
Relay?.start?.({ page: 'site-search', build: BUILD });
const log = (msg, attrs) => Relay?.log?.(msg, attrs);
const logError = (msg, attrs) => (Relay?.error ?? console.error)?.call(Relay, msg, attrs);

const $ = (id) => document.getElementById(id);
const el = (tag, attrs, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null) e.append(c);
  return e;
};

// ---- state ------------------------------------------------------------------------------------------------

const S = {
  q: params.get('q') || '',
  source: params.get('source') || '',
  kind: params.get('kind') || '',
  label: params.get('label') || '',
  repo: params.get('repo') || '', // a repo name: GitHub documents of that repo only (implies source=repo)
  shown: PAGE,
};
if (S.repo) S.source = 'repo';
let allRepos = false; // the repo drill-down lists every repo, not only the top REPO_TOP
let cs = null; // search handle
let cat = null; // catalog: { labels, byId, tree, docLabels, labelDocs, docSets }
let seq = 0;
let timer = 0;
let focusAfter = -1;

const SOURCE_NAMES = { 'austegard.com': 'austegard.com', muninn: 'Muninn', repo: 'GitHub repos' };
const sourceName = (s) => SOURCE_NAMES[s] ?? s;

function syncUrl() {
  const p = new URLSearchParams();
  if (S.q) p.set('q', S.q);
  if (S.source) p.set('source', S.source);
  if (S.kind) p.set('kind', S.kind);
  if (S.label) p.set('label', S.label);
  if (S.repo) p.set('repo', S.repo);
  if (params.get('index')) p.set('index', params.get('index'));
  const qs = p.toString();
  history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
}

// ---- catalog files ---------------------------------------------------------------------------------------

async function gunzip(buf) {
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function loadCatalog(nDocs) {
  const t = performance.now();
  const root = new URL(indexBase.endsWith('/') ? indexBase : `${indexBase}/`, location.href);
  try {
    const [lr, dr] = await Promise.all([fetch(new URL('labels.json', root)), fetch(new URL('doclabels.bin', root))]);
    if (!lr.ok || !dr.ok) throw new Error(`labels ${lr.status} doclabels ${dr.status}`);
    const lj = await lr.json();
    const rawGz = await dr.arrayBuffer();
    const raw = await gunzip(rawGz);
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const n = lj.nDocs ?? nDocs;
    if (n !== nDocs) throw new Error(`labels cover ${n} documents, index has ${nDocs}`);
    const offs = new Uint32Array(n + 1);
    for (let i = 0; i <= n; i++) offs[i] = dv.getUint32(4 * i, true);
    const base = 4 * (n + 1);
    const labels = lj.labels;
    const byId = new Map(labels.map((l) => [l.id, l]));
    const scale = lj.scoreScale ?? 1;
    // assigned[d] = [[label, score 0..1]], strongest first
    const assigned = new Array(n);
    for (let d = 0; d < n; d++) {
      const a = [];
      for (let j = offs[d]; j < offs[d + 1]; j++) a.push([dv.getUint16(base + 3 * j, true), (raw[base + 3 * j + 2] / 255) * scale]);
      a.sort((x, y) => y[1] - x[1]);
      assigned[d] = a;
    }
    // membership with ancestors; labelDocs[l] = Map(doc -> best score over l and its descendants)
    const labelDocs = labels.map(() => new Map());
    const docSets = new Array(n);
    for (let d = 0; d < n; d++) {
      const set = new Set();
      for (const [l, sc] of assigned[d]) {
        for (let x = l; x != null; x = labels[x].parent) {
          set.add(x);
          const m = labelDocs[x];
          if (!(m.get(d) >= sc)) m.set(d, sc);
        }
      }
      docSets[d] = set;
    }
    cat = { labels, byId, tree: lj.tree, assigned, labelDocs, docSets };
    log('load:catalog', { ms: Math.round(performance.now() - t), labels: labels.length, bytes: rawGz.byteLength });
  } catch (e) {
    cat = null;
    log('load:catalog-absent', { reason: String(e.message || e) });
  }
}

// ---- facets -----------------------------------------------------------------------------------------------

const passes = (d, f, meta) =>
  (!f.source || meta.sourceOf(d) === f.source) && (!f.kind || meta.kindOf(d) === f.kind) && (!f.label || !!cat?.docSets[d].has(cat.byId.get(f.label)?.i))
  && (!f.repo || meta.repoOf(d) === f.repo);

function makeMeta(m, corpus) {
  const { docSource, docKind, docSection } = corpus;
  const sectionOf = docSection ? (d) => m.sections[docSection[d]] : () => null;
  return {
    sourceOf: (d) => m.sources[docSource[d]],
    kindOf: (d) => m.kinds[docKind[d]],
    // the repo of a GitHub document; null elsewhere and on an index without the section table
    repoOf: (d) => (m.sources[docSource[d]] === 'repo' ? sectionOf(d) : null),
    hasRepos: !!docSection,
  };
}

/** Counts for the facet groups over a list of doc ids, each group counted under the other filters.
 *  The repo drill-down is part of Source: source counts ignore it, every other group respects it. */
function countFacets(ids, meta) {
  const src = new Map();
  const kind = new Map();
  const lab = new Map();
  const repo = new Map();
  for (const d of ids) {
    const s = meta.sourceOf(d);
    const k = meta.kindOf(d);
    const r = meta.repoOf(d);
    const okS = !S.source || s === S.source;
    const okR = !S.repo || r === S.repo;
    const okK = !S.kind || k === S.kind;
    const okL = !S.label || !!cat?.docSets[d].has(cat.byId.get(S.label)?.i);
    if (okK && okL) src.set(s, (src.get(s) ?? 0) + 1);
    if (r && okK && okL) repo.set(r, (repo.get(r) ?? 0) + 1);
    if (okS && okR && okL) kind.set(k, (kind.get(k) ?? 0) + 1);
    if (okS && okR && okK && cat) for (const l of cat.docSets[d]) lab.set(l, (lab.get(l) ?? 0) + 1);
  }
  return { src, kind, lab, repo };
}

function facetButton(text, n, pressed, onclick) {
  return el('li', null, el('button', { type: 'button', 'aria-pressed': String(pressed), onclick }, text, n == null ? null : el('span', { class: 'n', text: String(n) })));
}

function toggle(key, value) {
  S[key] = S[key] === value ? '' : value;
  if (key === 'source' && S.source !== 'repo') S.repo = '';
  if (key === 'repo' && S.repo) S.source = 'repo';
  if (key === 'source' || key === 'repo') allRepos = false;
  S.shown = PAGE;
  refresh(true);
}

function renderFacets(counts, meta) {
  const box = $('facets');
  box.replaceChildren();
  const group = (title, items) => {
    if (!items.length) return;
    box.append(el('div', { class: 'fgroup', role: 'group', 'aria-label': title }, el('h2', { text: title }), el('ul', { class: 'fl' }, items)));
  };
  const entries = (map, selected) => {
    const a = [...map].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
    if (selected && !map.has(selected)) a.push([selected, 0]);
    return a;
  };
  const srcItems = [];
  for (const [s, n] of entries(counts.src, S.source)) {
    srcItems.push(facetButton(sourceName(s), n, S.source === s, () => toggle('source', s)));
    // drill-down: with GitHub repos selected, its repos follow it, like a topic's subtopics
    if (s !== 'repo' || S.source !== 'repo' || !meta.hasRepos) continue;
    const repos = entries(counts.repo, S.repo);
    const shown = allRepos ? repos : repos.filter(([r], i) => i < REPO_TOP || r === S.repo);
    for (const [r, k] of shown) srcItems.push(facetButton(`└ ${r}`, k, S.repo === r, () => toggle('repo', r)));
    if (shown.length < repos.length) {
      srcItems.push(el('li', null, el('button', { type: 'button', class: 'more-repos', onclick: () => { allRepos = true; renderFacets(counts, meta); } },
        `└ ${repos.length - shown.length} more repos`)));
    }
  }
  group('Source', srcItems);
  group('Kind', entries(counts.kind, S.kind).map(([k, n]) => facetButton(k, n, S.kind === k, () => toggle('kind', k))));
  if (cat && S.q) {
    const sel = S.label ? cat.byId.get(S.label) : null;
    const top = sel ? (sel.parent == null ? sel : cat.labels[sel.parent]) : null;
    let ls;
    if (top) ls = [top, ...cat.labels.filter((l) => l.parent === top.i)];
    else ls = cat.labels.filter((l) => l.parent == null);
    const items = ls
      .map((l) => [l, counts.lab.get(l.i) ?? 0])
      .filter(([l, n]) => n > 0 || l.id === S.label)
      .sort((a, b) => (a[0] === top ? -1 : b[0] === top ? 1 : b[1] - a[1] || a[0].i - b[0].i))
      .map(([l, n]) => facetButton(l.parent != null ? `└ ${l.name}` : l.name, n, S.label === l.id, () => toggle('label', l.id)));
    group('Topic', items);
  }
  const active = [S.repo || (S.source && sourceName(S.source)), S.kind, S.label && cat?.byId.get(S.label)?.name].filter(Boolean);
  $('facet-sum').textContent = active.length ? `(${active.join(', ')})` : '';
}

// ---- result rows -------------------------------------------------------------------------------------------

const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function highlight(text, detail) {
  const exact = detail.filter((x) => x.via === 'exact' && !x.token.startsWith('##')).map((x) => x.token);
  const expanded = detail.filter((x) => x.via === 'expanded' && !x.token.startsWith('##')).map((x) => x.token);
  const frag = document.createDocumentFragment();
  let last = 0;
  for (const m of text.matchAll(/[\p{L}\p{N}_]+/gu)) {
    const w = fold(m[0]);
    const hit = exact.some((t) => w === t || (t.length >= 4 && w.startsWith(t)));
    const exp = !hit && expanded.some((t) => t.length >= 4 && w.startsWith(t));
    if (!hit && !exp) continue;
    if (m.index > last) frag.append(text.slice(last, m.index));
    frag.append(el('mark', { class: hit ? 'hit' : 'exp', text: m[0] }));
    last = m.index + m[0].length;
  }
  if (last < text.length) frag.append(text.slice(last));
  return frag;
}

function badges(r) {
  const src = r.source === 'repo'
    ? (r.section && cs?.corpus?.docSection
      ? el('button', { type: 'button', class: 'badge src-repo', title: `Show only GitHub results from ${r.section}`, 'aria-pressed': String(S.repo === r.section), onclick: () => toggle('repo', r.section), text: `GitHub · ${r.section}` })
      : el('span', { class: 'badge src-repo', title: 'GitHub repository', text: `GitHub · ${r.section || 'repo'}` }))
    : el('span', { class: `badge src-${r.source === 'muninn' ? 'muninn' : 'site'}`, text: sourceName(r.source) });
  return [src, el('span', { text: r.kind }), r.date ? el('time', { datetime: String(r.date).slice(0, 10), text: String(r.date).slice(0, 10) }) : null];
}

function labelChips(d) {
  if (!cat) return null;
  const chips = [];
  for (const [l] of cat.assigned[d]) {
    if (chips.length >= 3) break;
    const lab = cat.labels[l];
    chips.push(el('button', { type: 'button', class: 'chip', 'aria-pressed': String(S.label === lab.id), title: `Show only: ${lab.name}`, onclick: () => toggle('label', lab.id), text: lab.name }));
  }
  return chips.length ? el('div', { class: 'chips', role: 'group', 'aria-label': 'Topics' }, chips) : null;
}

function whyLine(detail) {
  if (!detail?.length) return null;
  const seen = new Set();
  const out = [];
  for (const x of detail) {
    const t = x.token.replace(/^##/, '');
    const key = `${x.via}:${t}`;
    if (seen.has(key) || out.length >= 8) continue;
    seen.add(key);
    out.push(el('span', { class: x.via === 'expanded' ? 'exp' : null, text: t }));
  }
  const kids = ['matched: '];
  out.forEach((o, i) => { if (i) kids.push(', '); kids.push(o); });
  return el('p', { class: 'why', title: 'Plain words are in the passage; italic ones matched through a neighbouring term' }, kids);
}

function row(r, i) {
  // ?index= can name anyone's index, so a result may link to a web page but never to javascript:
  const url = /^(https?:)?\//i.test(r.url) ? r.url : '#';
  const href = r.anchor ? `${url}#${r.anchor}` : url;
  const path = r.heading ? r.heading.replaceAll(' › ', ' › ') : '';
  return el('li', { class: 'res' },
    el('h3', null, el('a', { href, 'data-i': i, text: r.title || r.url })),
    el('div', { class: 'meta' }, badges(r)),
    path ? el('p', { class: 'path', text: path }) : null,
    r.snippet ? el('p', { class: 'snip' }, highlight(r.snippet, r.matchedDetail || [])) : null,
    whyLine(r.matchedDetail),
    labelChips(r.id));
}

function renderRows(rows, total) {
  const list = $('results');
  list.replaceChildren(...rows.map(row));
  const more = $('more');
  more.hidden = rows.length >= total;
  if (focusAfter >= 0) {
    list.querySelector(`a[data-i="${focusAfter}"]`)?.focus();
    focusAfter = -1;
  }
}

// ---- views --------------------------------------------------------------------------------------------------

function status(text, bad) {
  const s = $('status');
  s.textContent = text;
  s.classList.toggle('bad', !!bad);
}

function setHead(title, count, extra) {
  const h = $('head');
  h.replaceChildren(...[el('h2', { text: title }), el('span', { text: count }), extra].filter(Boolean));
}

async function runQuery(my) {
  const meta = makeMeta(cs.manifest, cs.corpus);
  let counts = null;
  let total = 0;
  const before = cs.stats.bytes;
  const t = performance.now();
  const rows = await cs.search(S.q, {
    k: S.shown,
    select(best) {
      counts = countFacets(best.map((b) => b[0]), meta);
      const kept = best.filter((b) => passes(b[0], S, meta)).map(([d, c, s]) => [d, c, s * (KIND_PRIOR[meta.kindOf(d)] ?? 1)])
        .sort((a, b) => b[2] - a[2] || a[0] - b[0]);
      total = kept.length;
      return kept;
    },
  });
  if (my !== seq) return;
  const ms = Math.round(performance.now() - t);
  renderFacets(counts ?? { src: new Map(), kind: new Map(), lab: new Map(), repo: new Map() }, meta);
  $('catalog').replaceChildren();
  setHead(total ? `${total} ${total === 1 ? 'document' : 'documents'}` : 'No documents', `${ms} ms`);
  renderRows(rows, total);
  status(total ? '' : 'Nothing matches those words. Try fewer, or different ones.');
  log('query', { len: S.q.length, ms, bytes: cs.stats.bytes - before, results: total, filters: [S.source, S.repo, S.kind, S.label].filter(Boolean).length });
}

async function runCatalog(my) {
  const meta = makeMeta(cs.manifest, cs.corpus);
  const n = cs.corpus.nDocs;
  const all = Array.from({ length: n }, (_, d) => d);
  const counts = countFacets(all, meta);
  renderFacets(counts, meta);
  const ok = (d) => (!S.source || meta.sourceOf(d) === S.source) && (!S.kind || meta.kindOf(d) === S.kind) && (!S.repo || meta.repoOf(d) === S.repo);
  const catEl = $('catalog');
  if (!cat) {
    catEl.replaceChildren();
    setHead(`${n} documents`, '');
    const ids = all.filter(ok);
    const docs = await cs.docs(ids.slice(0, S.shown));
    if (my !== seq) return;
    setHead(`${ids.length} documents`, 'newest sources first');
    renderRows(docs, ids.length);
    status('Type to search.');
    return;
  }
  const lab = S.label ? cat.byId.get(S.label) : null;
  if (!lab) {
    const cnt = (l) => { let c = 0; for (const d of cat.labelDocs[l.i].keys()) if (ok(d)) c++; return c; };
    const sec = cat.tree.map((p) => {
      const kids = p.children.map((c) => [c, cnt(cat.labels[c.i])]).filter(([, c]) => c > 0);
      const pn = cnt(cat.labels[p.i]);
      if (!pn) return null;
      return el('section', { 'aria-label': p.name },
        el('h3', null, el('button', { type: 'button', onclick: () => toggle('label', p.id) }, p.name, el('span', { class: 'n', text: String(pn) }))),
        el('ul', { class: 'fl' }, kids.map(([c, k]) => facetButton(c.name, k, false, () => toggle('label', c.id)))));
    }).filter(Boolean);
    catEl.replaceChildren(el('div', { class: 'cat' }, sec));
    $('results').replaceChildren();
    $('more').hidden = true;
    setHead('Topics', `${cat.tree.length} topics, ${n} documents`);
    status('');
    log('catalog', { topics: sec.length });
    return;
  }
  // a label's documents, best score first
  const entries = [...cat.labelDocs[lab.i]].filter(([d]) => ok(d)).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const docs = await cs.docs(entries.slice(0, S.shown).map((e) => e[0]));
  if (my !== seq) return;
  const parent = lab.parent != null ? cat.labels[lab.parent] : null;
  const kids = cat.labels.filter((l) => l.parent === lab.i);
  const nav = el('div', { class: 'cat' }, el('ul', { class: 'fl' },
    parent ? facetButton(`↑ ${parent.name}`, null, false, () => { S.label = parent.id; S.shown = PAGE; refresh(true); }) : null,
    kids.map((c) => facetButton(c.name, cat.labelDocs[c.i].size, false, () => { S.label = c.id; S.shown = PAGE; refresh(true); }))));
  catEl.replaceChildren(nav);
  setHead(lab.name, `${entries.length} documents, best match first`, el('button', { type: 'button', onclick: () => { S.label = ''; S.shown = PAGE; refresh(true); }, text: 'All topics' }));
  renderRows(docs, entries.length);
  status('');
  log('label', { label: lab.id, docs: entries.length });
}

async function refresh(immediate) {
  clearTimeout(timer);
  const go = async () => {
    if (!cs?.corpus || !readyDone) return;
    const my = ++seq;
    S.q = $('q').value.trim();
    syncUrl();
    try {
      if (S.q) await runQuery(my);
      else await runCatalog(my);
    } catch (e) {
      if (my !== seq) return;
      status(`Search failed: ${e.message || e}`, true);
      logError('search failed', { message: String(e.message || e), stack: String(e.stack || '').slice(0, 400) });
    }
  };
  if (immediate) return go();
  timer = setTimeout(go, PAUSE_MS);
}

let readyDone = false;

// ---- boot --------------------------------------------------------------------------------------------------

function wire() {
  const q = $('q');
  q.value = S.q;
  q.addEventListener('input', () => { S.shown = PAGE; refresh(false); });
  $('form').addEventListener('submit', (e) => { e.preventDefault(); S.shown = PAGE; refresh(true); });
  $('more').addEventListener('click', () => { focusAfter = S.shown; S.shown += PAGE; refresh(true); });
  const fb = $('facets-box');
  const mq = matchMedia('(min-width: 900px)');
  const setOpen = () => { fb.open = mq.matches || !!(S.source || S.kind || S.label || S.repo); };
  setOpen();
  mq.addEventListener?.('change', () => { if (mq.matches) fb.open = true; });
  fb.addEventListener('toggle', () => { if (mq.matches && !fb.open) fb.open = true; });

  document.addEventListener('keydown', (e) => {
    const t = e.target;
    const typing = t instanceof HTMLElement && (t.matches('input, textarea, select') || t.isContentEditable);
    if ((e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
      e.preventDefault();
      q.focus();
      q.select();
      return;
    }
    if (e.key === 'Escape' && t === q && q.value) { q.value = ''; S.shown = PAGE; refresh(true); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const links = [...document.querySelectorAll('#results h3 a')];
    if (!links.length) return;
    const at = links.indexOf(t);
    if (t === q && e.key === 'ArrowDown') { e.preventDefault(); links[0].focus(); }
    else if (at >= 0) {
      e.preventDefault();
      if (e.key === 'ArrowDown') links[Math.min(at + 1, links.length - 1)].focus();
      else if (at === 0) q.focus();
      else links[at - 1].focus();
    }
  });

  // reload once when a newer build is published (cached page)
  fetch('build.json', { cache: 'no-store' }).then((r) => r.json()).then((j) => {
    if (j.build && j.build !== BUILD && sessionStorage.getItem('site-search:reloaded') !== j.build) {
      sessionStorage.setItem('site-search:reloaded', j.build);
      log('build changed, reloading', { from: BUILD, to: j.build });
      location.reload();
    }
  }).catch(() => {});
}

async function boot() {
  log('load:start', { build: BUILD, index: indexBase === DEFAULT_INDEX ? 'default' : 'custom' });
  wire();
  if (S.q) status('Loading index…');
  else status('Loading index…');
  try {
    cs = createSearch(indexBase);
    await cs.ready();
    log('load:index', { ms: Math.round(performance.now() - t0), bytes: cs.stats.bytes, docs: cs.manifest.nDocs, chunks: cs.manifest.nChunks });
    await loadCatalog(cs.manifest.nDocs);
    if (!cat) S.label = '';
    if (!cs.corpus.docSection) S.repo = '';
    readyDone = true;
    status('');
    await refresh(true);
    log('load:done', { ms: Math.round(performance.now() - t0), bytes: cs.stats.bytes });
  } catch (e) {
    status(`The search index could not be loaded: ${e.message || e}`, true);
    logError('load failed', { message: String(e.message || e) });
  }
}

addEventListener('error', (e) => logError('window error', { message: e.message }));
boot();
