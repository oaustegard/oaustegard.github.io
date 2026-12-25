#!/usr/bin/env node
// Page check: opens every page of the site in headless Chromium, on a desktop and on a phone,
// and runs the functional checks in this folder.
//
//   node tests/pages/run.cjs                  every page
//   node tests/pages/run.cjs bsky/ fd.html    pages in these folders, or whose file name starts like this
//   node tests/pages/run.cjs --changed        pages (and checks) changed since the previous commit
//   node tests/pages/run.cjs --uncovered      list the pages that have no functional check
//   --no-live      skip checks marked `live` (they need a third-party service)
//   --jobs N       pages at a time (default 4)
//   --report FILE  also write the results as Markdown
//
// Exit 1 if a page fails twice in a row. Checks marked `live` are reported but never fail the run.
//
// The load check fails on an uncaught error, a missing file on this site, a blank page, or content
// wider than a phone screen. `known.json` lists exceptions, each with its reason.
//
// A functional check file is named after its page, with / written as __ and no .html
// (games/doom/index.html is games__doom.cjs), and exports { page, checks: [{ name, run }] }.
// Options per check: phone, live, url, init, perms, viewport, dark, offline, sw, timeout, before.
// A page outside blog/ without one is reported as uncovered and fails the run.
//
// Pages run at their real origin: requests to https://austegard.com are answered from this checkout,
// except /experiments/, which another repository publishes. Everything else goes to the network.

const { chromium, devices } = require('playwright');
const { expect } = require('playwright/test');
const { execSync } = require('child_process');
const fs = require('fs'), path = require('path');

const SITE = path.resolve(__dirname, '../..'), ORIGIN = 'https://austegard.com';
const args = process.argv.slice(2), has = f => args.includes(f), val = (f, d) => has(f) ? args[args.indexOf(f) + 1] : d;
const only = args.filter((a, i) => !a.startsWith('--') && !['--jobs', '--report'].includes(args[i - 1]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const git = cmd => execSync('git ' + cmd, { cwd: SITE }).toString().split('\n').filter(Boolean);

const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', webmanifest: 'application/manifest+json',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon', woff2: 'font/woff2', woff: 'font/woff',
  wasm: 'application/wasm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm', txt: 'text/plain', md: 'text/markdown',
  wgsl: 'text/plain', xml: 'application/xml', pdf: 'application/pdf' };
const typeOf = f => { const t = TYPES[path.extname(f).slice(1).toLowerCase()] || 'application/octet-stream'; return /^text|json|javascript|xml/.test(t) ? t + '; charset=utf-8' : t; };

// The file GitHub Pages would serve for a URL on this site.
function resolve(url) {
  const u = new URL(url), p = decodeURIComponent(u.pathname);
  let f = path.join(SITE, p);
  if (!f.startsWith(SITE)) return null;
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) {
    if (!p.endsWith('/')) return { redirect: u.origin + u.pathname + '/' + u.search };
    f = path.join(f, 'index.html');
  }
  if (!fs.existsSync(f) && fs.existsSync(f + '.html')) f += '.html';
  return fs.existsSync(f) ? { file: f } : null;
}

const LAUNCH = {
  args: ['--enable-unsafe-webgpu', '--use-vulkan=swiftshader', '--enable-features=Vulkan', '--use-webgpu-adapter=swiftshader', '--ignore-gpu-blocklist', '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
  proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined,
};

async function newContext(browser, o = {}) {
  const ctx = await browser.newContext({ ...(o.phone ? devices['iPhone 15'] : { viewport: o.viewport || { width: 1280, height: 800 } }), serviceWorkers: o.sw ? 'allow' : 'block',
    acceptDownloads: true, colorScheme: o.dark ? 'dark' : 'light', permissions: o.perms || ['clipboard-read', 'clipboard-write'] });
  if (o.init) await ctx.addInitScript(o.init);
  await ctx.route('**/*', async route => {
    const url = route.request().url();
    if (/^https:\/\/(www\.)?austegard\.com\//.test(url)) {
      const hit = resolve(url);
      if (hit?.redirect) return route.fulfill({ status: 301, headers: { location: hit.redirect } });
      if (hit) return route.fulfill({ status: 200, body: fs.readFileSync(hit.file), headers: { 'content-type': typeOf(hit.file), 'access-control-allow-origin': '*' } });
      if (!url.startsWith(ORIGIN + '/experiments/')) return route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>404</h1>' });
    }
    return o.offline ? route.abort('internetdisconnected') : route.continue();
  });
  return ctx;
}

function watch(page) {
  const log = [];
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) log.push(`${m.type()}: ${m.text().slice(0, 400)}`); });
  page.on('pageerror', e => log.push(`pageerror: ${(e.stack || e.message || String(e)).slice(0, 500)}`));
  page.on('requestfailed', r => log.push(`requestfailed: ${r.failure()?.errorText} ${r.url().slice(0, 200)}`));
  page.on('response', r => { if (r.status() >= 400) log.push(`http ${r.status()}: ${r.url().slice(0, 200)}`); });
  return log;
}

async function loadCheck(browser, file, phone, known) {
  const ctx = await newContext(browser, { phone }), page = await ctx.newPage(), log = watch(page), bad = [];
  try {
    await page.goto(ORIGIN + '/' + file.replace(/(^|\/)index\.html$/, '$1'), { waitUntil: 'load', timeout: 40000 });
    await sleep(1500);
    const m = await Promise.race([sleep(known.slow ? 60000 : 20000).then(() => null), page.evaluate(() => ({
      blank: !(document.body?.innerText || '').trim() && !document.querySelector('canvas,svg,img,iframe,video'),
      over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      wide: [...document.querySelectorAll('body *')].find(e => { const r = e.getBoundingClientRect(); return r.width && r.right > document.documentElement.clientWidth + 4 && getComputedStyle(e).position !== 'fixed'; })?.outerHTML.slice(0, 80),
    }))]);
    if (!m) bad.push('the page stopped responding');
    else {
      if (m.blank) bad.push('blank page');
      if (phone && m.over > 4 && !known.overflow) bad.push(`${m.over}px wider than the phone screen: ${m.wide}`);
    }
  } catch (e) { bad.push(e.message.split('\n')[0]); }
  if (!known.errors) for (const l of new Set(log)) if (l.startsWith('pageerror') || /^http 404: https:\/\/austegard\.com\/(?!sitemap\.xml|experiments\/)/.test(l)) bad.push(l.split('\n')[0]);
  await Promise.race([ctx.close().catch(() => {}), sleep(4000)]);
  return bad.map(b => `${phone ? 'phone' : 'desktop'}: ${b}`);
}

async function functional(browser, page_, c) {
  const ctx = await newContext(browser, c), page = await ctx.newPage(), log = watch(page);
  const mock = (url, r) => ctx.route(url, x => { const v = typeof r === 'function' ? r(x.request()) : r;
    return x.fulfill({ status: v.status || 200, contentType: v.contentType || (v.json !== undefined ? 'application/json' : 'text/plain'), headers: { 'access-control-allow-origin': '*', ...(v.headers || {}) }, body: v.json !== undefined ? JSON.stringify(v.json) : (v.body ?? '') }); });
  let err = null;
  try {
    await Promise.race([(async () => {
      if (c.before) await c.before({ page, ctx, mock });
      await page.goto(ORIGIN + (c.url || page_), { waitUntil: 'load', timeout: 40000 });
      await c.run({ page, ctx, expect, log, sleep, mock, SITE });
    })(), sleep(c.timeout || 60000).then(() => { throw new Error('timed out'); })]);
  } catch (e) { err = String(e.message).replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter(l => l.trim()).slice(0, 4).join(' / ').slice(0, 500); }
  await Promise.race([ctx.close().catch(() => {}), sleep(4000)]);
  return err;
}

const checkName = f => f.replace(/\/index\.html$/, '').replace(/\.html$/, '').replace(/\//g, '__') + '.cjs';
(async () => {
  const known = JSON.parse(fs.readFileSync(path.join(__dirname, 'known.json'), 'utf8'));
  let pages = git('ls-files "*.html"').filter(f => !f.startsWith('tests/') && fs.existsSync(path.join(SITE, f)));
  const uncovered = pages.filter(f => !f.startsWith('blog/') && !known[f]?.noCheck && !fs.existsSync(path.join(__dirname, checkName(f))));
  if (has('--uncovered')) { console.log(uncovered.join('\n') || 'every page has a functional check, or a reason in known.json for having none'); return; }
  const shared = fs.readdirSync(__dirname).filter(f => f.startsWith('shared__'));
  if (has('--changed')) {
    const ch = git('diff --name-only HEAD~1 HEAD');
    pages = pages.filter(f => ch.includes(f) || ch.includes('tests/pages/' + checkName(f)) || (f.endsWith('/index.html') && f.split('/').length > 2 && ch.some(c => c.startsWith(path.dirname(f) + '/'))));
  } else if (only.length) pages = pages.filter(f => only.some(o => ('/' + f).includes('/' + o)));
  const jobs = pages.map(f => ({ name: f, file: f, check: path.join(__dirname, checkName(f)) }));
  if (!only.length && !has('--changed')) jobs.push(...shared.map(s => ({ name: 'tests/pages/' + s, check: path.join(__dirname, s) })));

  const results = [], live = [];
  const queue = [...jobs];
  await Promise.all(Array.from({ length: Math.min(+val('--jobs', 4), jobs.length) }, async () => {
    let browser = await chromium.launch(LAUNCH);
    while (queue.length) {
      const job = queue.shift(), mod = fs.existsSync(job.check) ? require(job.check) : null, fails = [];
      const once = async f => { if (!browser.isConnected()) browser = await chromium.launch(LAUNCH); try { return await f(); } catch (e) { return ['the browser stopped: ' + e.message.split('\n')[0]]; } };
      const twice = async f => { const r = await once(f); return r && r.length ? await once(f) : r; };
      if (job.file) for (const phone of [false, true]) fails.push(...await twice(() => loadCheck(browser, job.file, phone, known[job.file] || {})));
      for (const c of mod?.checks || []) {
        if (c.live && has('--no-live')) continue;
        const e = await twice(() => functional(browser, mod.page, c));
        if (e) (c.live ? live : fails).push(c.live ? `${job.name}: ${c.name}: ${e}` : `${c.name}: ${e}`);
      }
      results.push({ ...job, fails, checks: mod?.checks.length || 0 });
      console.log(`${fails.length ? 'FAIL' : 'ok  '} ${job.name} (${mod?.checks.length || 0} checks)${fails.map(f => '\n       ' + f).join('')}`);
    }
    await browser.close().catch(() => {});
  }));

  const failed = results.filter(r => r.fails.length).sort((a, b) => a.name.localeCompare(b.name));
  const missing = only.length || has('--changed') ? [] : uncovered;
  const md = [`${results.length} pages checked, ${results.reduce((n, r) => n + r.checks, 0)} functional checks, ${failed.length} pages failing.`,
    ...failed.map(r => `\n**${r.name}**\n${r.fails.map(f => '- ' + f.replace(/[<>`]/g, c => ({ '<': '&lt;', '>': '&gt;', '`': "'" })[c])).join('\n')}`),
    ...(missing.length ? [`\n**Pages without a functional check**\n${missing.map(f => '- ' + f).join('\n')}`] : []),
    ...(live.length ? [`\n**Third-party services that did not answer as expected (not counted as failures)**\n${live.map(f => '- ' + f.replace(/[<>`]/g, "'")).join('\n')}`] : [])].join('\n');
  console.log('\n' + md);
  if (val('--report')) fs.writeFileSync(val('--report'), md + '\n');
  process.exit(failed.length || missing.length ? 1 : 0);
})();
