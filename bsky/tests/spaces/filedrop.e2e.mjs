// FileDrop over spaces, end to end on the local network (see net.mjs).
//  1. Two accounts sign in with OAuth; B opens A's address link, A accepts, they connect through
//     each other's inbox, and B sends a file that A verifies. No public signal record may appear.
//  2. B signs in without the space permission (the page's fallback scope). A reads B's missing
//     declaration and both signal in public, as before spaces, and still connect.
import { launch, freshAccounts, routeLocalPlc, pdsLogin, PDS, SITE } from './helpers.mjs'

const browser = await launch()
const logs = {}
let failed = false

async function open(acct, query = '', { noSpaces = false } = {}) {
  const ctx = await browser.newContext()
  await routeLocalPlc(ctx)
  if (noSpaces) await ctx.addInitScript(() => {
    /* the page's own step-down state: ask for the fallback scope */
    if (location.port === '8000' && !sessionStorage.getItem('e2e-step')) {
      sessionStorage.setItem('e2e-step', '1')
      localStorage.setItem('bsky-oauth:step', JSON.stringify({ n: 1, at: Date.now() }))
    }
  })
  const page = await ctx.newPage()
  logs[acct.name] = []
  page.on('console', m => logs[acct.name].push(`[${m.type()}] ${m.text()}`))
  page.on('pageerror', e => logs[acct.name].push('[pageerror] ' + e.message))
  await page.goto(`${SITE}/bsky/filedrop.html${query}#nostun`)
  await page.fill('#login-handle', PDS)
  await page.click('#login-btn')
  await pdsLogin(page, acct.handle, acct.pass)
  await page.waitForURL(/127\.0\.0\.1:8000/, { timeout: 30000 })
  await page.waitForFunction(() => document.querySelector('#pair-card').style.display === '', null, { timeout: 30000 })
  return page
}
function publicSignals(dids) {
  let seen = 0
  const t = setInterval(async () => {
    for (const d of dids) {
      const j = await (await fetch(`${PDS}/xrpc/com.atproto.repo.listRecords?repo=${d}&collection=com.austegard.filedrop.signal`)).json().catch(() => ({}))
      seen += (j.records || []).length
    }
  }, 300)
  return { stop: () => { clearInterval(t); return seen } }
}
const connected = (pages) => Promise.all(pages.map(p => p.waitForFunction(() =>
  [...document.querySelectorAll('.pstate')].some(e => /^connected/.test(e.textContent)), null, { timeout: 60000 })))
function check(ok, what) { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed = true }
function dump() {
  for (const [n, l] of Object.entries(logs)) console.log(`--- ${n}\n` + l.filter(x => /atproto-rtc|ready|via|pageerror|error\]/.test(x)).slice(-25).join('\n'))
}

try {
  /* 1. private */
  const [a, b] = await freshAccounts(2)
  const watch = publicSignals([a.did, b.did])
  const pa = await open(a)
  const pb = await open(b, `?peer=${encodeURIComponent(a.did)}`)
  await pa.waitForSelector('button.acc:visible', { timeout: 60000 })
  await pa.click('button.acc:visible')
  await connected([pa, pb])
  check(/\(private\)/.test(await pa.textContent('.pstate')) && /\(private\)/.test(await pb.textContent('.pstate')), 'connected through the inboxes (private)')
  const [fc] = await Promise.all([pb.waitForEvent('filechooser'), pb.click('button.send')])
  await fc.setFiles({ name: 'hello.txt', mimeType: 'text/plain', buffer: Buffer.from('hello over a private space\n') })
  await pa.waitForSelector('#accept-btn:visible', { timeout: 20000 }).then(() => pa.click('#accept-btn')).catch(() => {})
  await pa.waitForFunction(() => /SHA-256 verified/.test(document.querySelector('#peers').textContent), null, { timeout: 20000 })
  check(true, 'file received, SHA-256 verified')
  await new Promise(r => setTimeout(r, 1500))
  check(watch.stop() === 0, 'no public signal record during the private run')
  /* one sign-in per site: Pad, opened in the same browser, must use FileDrop's sign-in with its own permissions */
  const pp = await pa.context().newPage()
  await pp.goto(`${SITE}/bsky/pad.html`)
  await pp.waitForSelector('#signOutBtn:visible', { timeout: 30000 })
  check(true, 'Pad in the same browser is signed in by FileDrop\'s sign-in')
  await pp.click('#shareBtn')
  await pp.waitForFunction(() => /synced via a Bluesky space/.test(document.querySelector('#statusText').textContent), null, { timeout: 30000 })
  check(true, 'and can share a pad into a space with it')
  await pa.context().close(); await pb.context().close()

  /* 2. public fallback */
  const [c, d] = await freshAccounts(2)
  const pc = await open(c)
  const pd = await open(d, `?peer=${encodeURIComponent(c.did)}`, { noSpaces: true })
  check(/signaling in public/.test(logs[d.name].join('\n')), 'the session without space access signals in public')
  /* public signals are found through Constellation, which cannot see a local PDS: C adds D by hand */
  await pc.fill('#peer-handle', d.did); await pc.click('#pair-btn')
  await connected([pc, pd])
  check(/public signaling/.test(await pc.textContent('.pstate')), 'connected through public records (public signaling)')
} catch (e) {
  console.log('FAIL ', e.message.split('\n')[0]); failed = true; dump()
}
await browser.close()
process.exit(failed ? 1 : 0)
