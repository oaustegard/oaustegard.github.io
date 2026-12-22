// Two browsers behind separate simulated home routers, one of them a phone that gets suspended. Linux, as root.
//   cd scripts/fd/tests/lab && bash lab.sh up 1 && NODE_PATH=$(npm root -g) node phone.mjs 1 phone-makes; bash lab.sh down 1
//   scenarios: phone-makes    the phone makes the link and is suspended while the laptop opens it
//              laptop-makes   nothing is suspended
//              transfer       the phone is suspended for 20 s in the middle of sending 120 MB
// Prints FAILED and exits with 1 when the pages do not connect within LIMIT seconds. V=1 prints the pages' logs.
// Up to 3 scenarios can run at once, each with a lab number of its own. The unit and browser tests cannot see what this
// finds, such as an attempt that is lost and tried again 12 s later: run phone-makes before every change to meeting.js goes out.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execSync } from 'node:child_process';

const { chromium } = createRequire(import.meta.url)('playwright');
const LIMIT = 3;
const [lab = '1', scenario = 'phone-makes'] = process.argv.slice(2);
const HERE = import.meta.dirname, ROOT = path.join(HERE, '../../../..');
const OUT = process.env.LAB_OUT || '/tmp/fd-lab', STUN = `100.64.${lab}.10`;
const started = Date.now();
const say = (...what) => console.log(scenario, ((Date.now() - started) / 1000).toFixed(1) + 's', ...what);
const wait = (s) => new Promise((resolve) => setTimeout(resolve, s * 1000));

/* the lobby of the browser tests */
const spec = fs.readFileSync(path.join(ROOT, 'tests/fd.spec.js'), 'utf8');
const lobby = new (eval('(' + spec.match(/class Lobby \{[\s\S]*?\n\}\n/)[0] + ')'))();
const sockets = { a: [], b: [] };

/** A browser in the network of host a (the phone) or b (the laptop). */
async function open(side) {
  const browser = await chromium.launch({ executablePath: `${OUT}/chr-${side}${lab}` });
  const context = await browser.newContext({ acceptDownloads: true });
  await context.route('**/*', (r) => {
    const url = new URL(r.request().url()), file = path.join(ROOT, url.pathname === '/fd' ? 'fd.html' : url.pathname);
    if (url.hostname !== 'austegard.com' || !fs.existsSync(file)) return r.abort();
    return r.fulfill({ path: file });
  });
  await context.routeWebSocket(/rally-lobby/, (ws) => { sockets[side].push(ws); lobby.enter(ws); });
  await context.addInitScript((ip) => {
    const Real = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Real { constructor(c) { super({ ...c, iceServers: [{ urls: `stun:${ip}:19302` }] }); } };
  }, STUN);
  const page = await context.newPage();
  if (process.env.V) page.on('console', (m) => say(side, m.text()));
  page.on('pageerror', (e) => say(side, 'PAGEERROR', e.message));
  return { browser, page };
}

const stun = spawn('ip', ['netns', 'exec', 'fdi' + lab, 'python3', path.join(HERE, 'stun.py'), STUN]);
const phone = await open('a'), laptop = await open('b');
const status = ({ page }) => page.evaluate(() => document.getElementById('status').textContent);
const connected = ({ page }) => page.waitForFunction(() => /Connected/.test(document.getElementById('status').textContent), null, { timeout: 30000, polling: 50 });

/* ---------- what a phone does when its browser leaves the screen ---------- */

const inPhone = `ip netns exec fda${lab} `;
const processes = () => execSync('ip netns pids fda' + lab).toString().trim().split('\n').map(Number);
const show = (state) => phone.page.evaluate((v) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
  document.dispatchEvent(new Event('visibilitychange'));
}, state);

/** The UDP ports in use never work again, and no event says so. */
function cutPorts() {
  const ports = [...execSync(inPhone + 'ss -Huan').toString().matchAll(/:(\d+)\s+\S+:\*/g)].map((m) => m[1]).filter((port) => +port > 1024);
  if (!ports.length) return 0;
  const rules = `${OUT}/cut${lab}.nft`;
  fs.writeFileSync(rules, `table ip dead${Date.now()} {
    chain o { type filter hook output priority 0; udp sport { ${ports} } drop; }
    chain i { type filter hook input priority 0; udp dport { ${ports} } drop; }
  }\n`);
  execSync(inPhone + 'nft -f ' + rules);
  return ports.length;
}

async function suspend() {
  await show('hidden');
  for (const pid of processes()) process.kill(pid, 'SIGSTOP');
  say('phone suspended,', cutPorts(), 'UDP ports cut');
  setTimeout(() => { for (const ws of sockets.a) { try { ws.close(); } catch { /* closed already */ } } }, 1000);
}

async function resume() {
  for (const pid of processes()) process.kill(pid, 'SIGCONT');
  await show('visible');
  say('phone back on screen');
}

/* ---------- the scenarios ---------- */

async function untilBothConnected(since, what) {
  await Promise.all([connected(phone), connected(laptop)]);
  const took = (Date.now() - since) / 1000;
  say(what, took, 's');
  if (took > LIMIT) throw new Error(`${what} took longer than ${LIMIT} s`);
}

let failed = false;
try {
  const [maker, opener] = scenario === 'laptop-makes' ? [laptop, phone] : [phone, laptop];
  await maker.page.goto('https://austegard.com/fd');
  await maker.page.waitForFunction(() => document.getElementById('invite-text').value);
  const link = await maker.page.inputValue('#invite-text');
  if (scenario === 'phone-makes') {
    await suspend();
    await opener.page.goto(link);
    await wait(12);
    say('laptop says:', await status(laptop));
    const since = Date.now();
    await resume();
    await untilBothConnected(since, 'CONNECTED after coming back:');
  } else {
    const since = Date.now();
    await opener.page.goto(link);
    await untilBothConnected(since, 'CONNECTED after opening the link:');
  }
  if (scenario === 'transfer') {
    const body = crypto.randomBytes(120e6), file = `${OUT}/big${lab}.bin`;
    fs.writeFileSync(file, body);
    await phone.page.setInputFiles('#file-input', file);
    const download = laptop.page.waitForEvent('download', { timeout: 90000 });
    await laptop.page.click('#accept-btn');
    await laptop.page.waitForFunction(() => document.querySelector('.file-row progress').value > 0.15, null, { polling: 20 });
    await suspend();
    await wait(20);
    say('laptop says:', await status(laptop), '|', await laptop.page.textContent('.f-status'));
    const since = Date.now();
    await resume();
    await untilBothConnected(since, 'RECONNECTED after coming back:');
    if (!fs.readFileSync(await (await download).path()).equals(body)) throw new Error('the file arrived damaged');
    say('file intact');
    fs.unlinkSync(file);
  }
} catch (e) {
  failed = true;
  say('FAILED', e.message.slice(0, 300), '| phone:', await status(phone).catch(() => '?'), '| laptop:', await status(laptop).catch(() => '?'));
}
for (const { browser } of [phone, laptop]) await Promise.race([browser.close(), wait(3)]);
stun.kill();
process.exit(failed ? 1 : 0);
