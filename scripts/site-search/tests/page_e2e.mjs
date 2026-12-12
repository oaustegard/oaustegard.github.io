#!/usr/bin/env node
// Browser test of /search/ (search/index.html + app.js) against a local index.
//
//   node scripts/site-search/tests/page_e2e.mjs [--index DIR] [--labels DIR] [--shots DIR]
//
// Serves the repo root with `python3 -m http.server` and the index (plus the catalog label files from --labels)
// on a second port with CORS, then drives Chromium through: load, the empty-box catalog, three queries (a
// navigational one, a muninn blog title, a reworded one), a facet click, a label click, a ?q= deep link, keyboard
// navigation, a load without label files, and a 375 px viewport. Any console error or page error fails the run.
// relay.js lives on the experiments project site, so it is stubbed here. Exit code 1 on any failure.

import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = fileURLToPath(new URL('../../../', import.meta.url));
const scratch = '/tmp/claude-0/s/871167151740/scratchpad/site-search';
const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const indexDir = opt('--index', `${scratch}/index`);
const labelsDir = opt('--labels', `${scratch}/catalog`);
const shots = opt('--shots', `${scratch}/shots`);
mkdirSync(shots, { recursive: true });

let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) failed++; };

// ---- servers ----
const PORT_SITE = 18080;
const PORT_INDEX = 18081;
const site = spawn('python3', ['-m', 'http.server', String(PORT_SITE), '--bind', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
const types = { '.json': 'application/json', '.bin': 'application/octet-stream', '.txt': 'text/plain' };
const idx = createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const m = u.pathname.match(/^\/(with|without)\/(.*)$/);
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (!m) { res.writeHead(404).end(); return; }
  const [, mode, rel] = m;
  const clean = normalize(rel).replace(/^(\.\.[/\\])+/, '');
  let file = join(indexDir, clean);
  if (mode === 'with' && (clean === 'labels.json' || clean === 'doclabels.bin')) file = join(labelsDir, clean);
  if (!existsSync(file) || !statSync(file).isFile() || (mode === 'without' && /^(labels\.json|doclabels\.bin)$/.test(clean))) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
}).listen(PORT_INDEX, '127.0.0.1');
for (let i = 0; i < 50; i++) {
  try { if ((await fetch(`http://127.0.0.1:${PORT_SITE}/search/index.html`)).ok) break; } catch {}
  await new Promise((r) => setTimeout(r, 100));
}

const withLabels = `http://127.0.0.1:${PORT_INDEX}/with/`;
const without = `http://127.0.0.1:${PORT_INDEX}/without/`;
const pageUrl = (qs = '', base = withLabels) => `http://127.0.0.1:${PORT_SITE}/search/?index=${encodeURIComponent(base)}${qs}`;

const browser = await chromium.launch({ args: ['--disable-dev-shm-usage', '--disable-gpu'] });
let errors = [];
async function newPage(viewport = { width: 1280, height: 900 }, tolerate = null) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  await ctx.route('**/experiments/gpu-bridge/web/relay.js', (r) =>
    r.fulfill({ contentType: 'text/javascript', body: 'globalThis.__relay=[];globalThis.Relay={start(o){__relay.push(["start",o])},log(m,a){__relay.push(["log",m,a])},warn(){},error(m,a){__relay.push(["error",m,a])}};' }));
  await ctx.route('**/scripts/weather.js', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  let page;
  for (let i = 0; ; i++) {
    try { page = await ctx.newPage(); break; } catch (e) { if (i >= 3) throw e; await new Promise((r) => setTimeout(r, 1500)); } // memory pressure on shared hosts
  }
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 404/.test(m.text()) && !(tolerate && tolerate.test(m.text()))) errors.push(`console: ${m.text()}`); });
  page.on('response', (r) => { if (r.status() === 404 && !(tolerate && tolerate.test(r.url()))) errors.push(`404: ${r.url()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => { if (!/weather|met\.no|kartverket/.test(r.url())) errors.push(`requestfailed: ${r.url()}`); });
  return page;
}
const settled = (page) => page.waitForFunction(() => document.getElementById('status').textContent !== 'Loading index…', null, { timeout: 30000 });
const rows = (page) => page.$$eval('#results .res', (ls) => ls.map((l) => ({
  title: l.querySelector('h3 a').textContent, href: l.querySelector('h3 a').getAttribute('href'),
  badge: l.querySelector('.badge')?.textContent ?? '', snippet: l.querySelector('.snip')?.textContent ?? '',
  hits: l.querySelectorAll('mark.hit').length, why: l.querySelector('.why')?.textContent ?? '', chips: l.querySelectorAll('.chip').length,
})));
async function type(page, text) {
  await page.fill('#q', '');
  await page.waitForTimeout(250);
  const t = Date.now();
  await page.fill('#q', text);
  await page.waitForFunction((n) => document.getElementById('q').value === n && document.querySelectorAll('#results .res').length > 0, text, { timeout: 15000 });
  await page.waitForTimeout(50);
  return Date.now() - t;
}

try {
  // 1. desktop: load, catalog with empty box
  let page = await newPage();
  const t0 = Date.now();
  await page.goto(pageUrl());
  await settled(page);
  await page.waitForSelector('#catalog .cat section', { timeout: 15000 });
  console.log(`load to catalog: ${Date.now() - t0} ms`);
  const sections = await page.$$eval('#catalog .cat section', (s) => s.length);
  check(sections >= 10, `empty box shows the label catalog (${sections} topics)`);
  check(await page.$$eval('#facets .fgroup', (g) => g.length) >= 2, 'Source and Kind facets are present on an empty box');
  check((await page.$$eval('#results .res', (r) => r.length)) === 0, 'no result rows while the catalog shows');
  await page.screenshot({ path: join(shots, 'desktop-catalog.png') });

  // 2. label click opens its documents by score
  const firstLabel = page.locator('#catalog .cat h3 button').first();
  const labelName = (await firstLabel.textContent()).replace(/\d+$/, '');
  await firstLabel.click();
  await page.waitForSelector('#results .res');
  const labelRows = await rows(page);
  check(labelRows.length === 20, `a label lists its documents (20 shown): ${labelName}`);
  check(new URL(page.url()).searchParams.has('label'), 'label is in the URL');
  await page.click('#head button');
  await page.waitForSelector('#catalog .cat section');

  // 3. three queries
  let ms = await type(page, 'tire volume');
  let r = await rows(page);
  console.log(`  "tire volume": ${r.length} rows, ${ms} ms, top: ${r.slice(0, 3).map((x) => x.title).join(' | ')}`);
  check(r.length === 20, 'navigational query fills 20 results');
  check(/tire/i.test(r[0].title) && r[0].href.includes('/biking/'), `navigational query: top result is the tire page (${r[0].title})`);
  check(r.slice(0, 5).every((x) => x.snippet.length > 20), 'results carry snippets');
  check(r.slice(0, 5).some((x) => x.hits > 0), 'exact-match words are highlighted');
  check(r.slice(0, 5).every((x) => /^matched: /.test(x.why)), 'each result has a why line');
  check(await page.$$eval('#results .res .meta .badge', (b) => b.length === 20), 'each result has a source badge');
  check(new URL(page.url()).searchParams.get('q') === 'tire volume', 'typing updates ?q= with replaceState');
  check(ms < 2000, `first result set rendered in ${ms} ms (incl. 150 ms pause and fill)`);
  await page.screenshot({ path: join(shots, 'desktop-results.png') });

  const title = 'A decision model made of Haiku';
  await type(page, title);
  r = await rows(page);
  console.log(`  muninn title: top: ${r.slice(0, 3).map((x) => x.title).join(' | ')}`);
  check(r.slice(0, 3).some((x) => x.title === title), 'muninn blog title query finds the post in the top 3');
  check(r.find((x) => x.title === title)?.badge === 'Muninn', 'its badge reads Muninn');

  await type(page, 'how much air is in a bicycle tire');
  r = await rows(page);
  console.log(`  reworded: top: ${r.slice(0, 3).map((x) => x.title).join(' | ')}`);
  check(r.slice(0, 5).some((x) => /tire/i.test(x.title)), 'reworded query finds a tire page in the top 5');

  // 4. facet click narrows
  await type(page, 'memory for agents');
  const before = (await rows(page)).length;
  const headBefore = await page.textContent('#head h2');
  const srcBtn = page.locator('#facets .fgroup[aria-label="Source"] button', { hasText: 'Muninn' });
  await srcBtn.click();
  await page.waitForFunction(() => [...document.querySelectorAll('#results .res .badge')].every((b) => b.textContent === 'Muninn') && document.querySelectorAll('#results .res').length > 0);
  const after = await rows(page);
  const headAfter = await page.textContent('#head h2');
  check(after.every((x) => x.badge === 'Muninn') && headAfter !== headBefore, `source facet narrows results (${headBefore} -> ${headAfter})`);
  check(new URL(page.url()).searchParams.get('source') === 'muninn', 'facet is in the URL');
  const topics = await page.$$eval('#facets .fgroup[aria-label="Topic"] button', (b) => b.length);
  check(topics > 0, `topic facet shown with a query (${topics})`);
  check(before === 20, 'unfiltered query shows 20');
  await srcBtn.click();

  // 4b. GitHub repos drill down to one repo; a folder README of the site repo is found
  await type(page, 'Bluesky list-check');
  const ghBtn = page.locator('#facets .fgroup[aria-label="Source"] button', { hasText: 'GitHub repos' });
  await ghBtn.click();
  await page.waitForFunction(() => [...document.querySelectorAll('#facets .fgroup[aria-label="Source"] button')].some((b) => b.textContent.startsWith('└ ')));
  r = await rows(page);
  check(r.length > 0 && r.every((x) => x.badge.startsWith('GitHub · ')), `source=repo shows GitHub results only (${r.length})`);
  check(r.some((x) => x.href.includes('/oaustegard.github.io/blob/main/bsky/list-check/README.md')), 'source=repo finds bsky/list-check/README.md');
  const repoBtn = page.locator('#facets .fgroup[aria-label="Source"] button', { hasText: '└ ' }).first();
  const repoName = (await repoBtn.evaluate((b) => b.firstChild.textContent)).replace(/^└ /, '');
  await repoBtn.click();
  await page.waitForFunction((n) => new URL(location.href).searchParams.get('repo') === n
    && [...document.querySelectorAll('#results .res .badge')].every((b) => b.textContent === `GitHub · ${n}`), repoName);
  check((await rows(page)).length > 0, `repo drill-down narrows to ${repoName}, in the URL`);
  await page.locator('#results .res button.badge').first().click(); // the pressed badge clears the repo again
  await page.waitForFunction(() => !new URL(location.href).searchParams.get('repo'));
  check(new URL(page.url()).searchParams.get('source') === 'repo', 'clicking the pressed repo badge clears the repo, keeps GitHub');
  await ghBtn.click();
  await page.waitForFunction(() => !new URL(location.href).searchParams.get('source'));

  // 5. keyboard
  await page.focus('#q');
  await page.keyboard.press('ArrowDown');
  check(await page.evaluate(() => document.activeElement?.matches('#results h3 a')), 'ArrowDown moves from the box to the first result');
  await page.keyboard.press('ArrowDown');
  check(await page.evaluate(() => document.activeElement?.dataset.i === '1'), 'ArrowDown moves between results');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  check(await page.evaluate(() => document.activeElement?.id === 'q'), 'ArrowUp from the first result returns to the box');
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('/');
  check(await page.evaluate(() => document.activeElement?.id === 'q'), '/ focuses the box');
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Control+k');
  check(await page.evaluate(() => document.activeElement?.id === 'q'), 'Ctrl+K focuses the box');

  // 6. more
  await page.fill('#q', 'tire volume');
  await page.waitForTimeout(400);
  await page.click('#more');
  await page.waitForFunction(() => document.querySelectorAll('#results .res').length === 40);
  check(true, '"Show more" adds 20 results');

  // 7. relay log
  const relay = await page.evaluate(() => globalThis.__relay);
  const msgs = relay.map((x) => (x[0] === 'start' ? 'start' : x[1]));
  check(relay[0][0] === 'start' && relay[0][1].page === 'site-search', 'Relay.start({page: "site-search"})');
  check(['load:index', 'load:catalog', 'load:done', 'query'].every((m) => msgs.includes(m)), `Relay.log stages: ${[...new Set(msgs)].join(', ')}`);
  const q1 = relay.find((x) => x[1] === 'query');
  check(q1 && typeof q1[2].len === 'number' && !('q' in q1[2]) && 'bytes' in q1[2] && 'ms' in q1[2], 'query log carries length, timing and bytes, not the text');
  await page.context().close();

  // 8. deep link
  page = await newPage();
  await page.goto(pageUrl('&q=persistent+memory+for+agents'));
  await settled(page);
  await page.waitForSelector('#results .res');
  check((await page.inputValue('#q')) === 'persistent memory for agents', '?q= deep link fills the box');
  r = await rows(page);
  check(r.length === 20 && r[0].hits > 0, `?q= deep link runs the search (top: ${r[0].title})`);
  await page.context().close();

  // 9. deep link with source + label
  page = await newPage();
  await page.goto(pageUrl('&source=muninn&label=search'));
  await settled(page);
  await page.waitForSelector('#results .res');
  r = await rows(page);
  check(r.length > 0 && r.every((x) => x.badge === 'Muninn'), `?source=&label= deep link lists ${r.length} muninn documents`);
  await page.context().close();

  // 10. without label files: facets still work, no catalog
  errors.push(...[]);
  const mark = errors.length;
  page = await newPage({ width: 1280, height: 900 }, /labels\.json|doclabels\.bin/);
  await page.goto(pageUrl('&q=tire+volume', without));
  await settled(page);
  await page.waitForSelector('#results .res');
  check((await rows(page))[0].chips === 0, 'without label files: results have no chips');
  check((await page.$$eval('#facets .fgroup', (g) => g.length)) === 2, 'without label files: Source and Kind facets only');
  await page.fill('#q', '');
  await page.waitForFunction(() => document.querySelectorAll('#results .res').length > 0 && !document.querySelector('#results .res h3 a')?.closest('li')?.querySelector('.snip'));
  check(true, 'without label files: empty box lists documents');
  await page.context().close();
  void mark;

  // 11. mobile
  page = await newPage({ width: 375, height: 812 });
  await page.goto(pageUrl('&q=tire+volume'));
  await settled(page);
  await page.waitForSelector('#results .res');
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(over <= 0, `no horizontal overflow at 375 px (${over})`);
  check(await page.$eval('#facets-box', (d) => !d.open), 'facets are collapsed on mobile unless a filter is set');
  await page.screenshot({ path: join(shots, 'mobile-results.png') });
  await page.context().close();

  check(errors.length === 0, `no console errors${errors.length ? `: ${errors.slice(0, 5).join(' || ')}` : ''}`);
} catch (e) {
  failed++;
  console.log(`FAIL exception: ${e.stack || e}`);
} finally {
  await browser.close();
  idx.close();
  site.kill();
}
console.log(`screenshots: ${shots}/desktop-results.png ${shots}/desktop-catalog.png ${shots}/mobile-results.png`);
console.log(failed ? `FAILED (${failed})` : 'PASS');
process.exit(failed ? 1 : 0);
