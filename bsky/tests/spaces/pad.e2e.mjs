// Pad over spaces, end to end on the local network (see net.mjs).
// The owner types, clicks Share and signs in (OAuth), and comes back sharing; the pad space is
// created and holds the owner's text. A signed-out guest reads it. The guest clicks Join, signs in,
// connects live through the private inboxes and edits; the owner sees the edit. With both gone, a
// fresh signed-out browser reads both edits from the space. No public pad or signal record appears.
import { launch, freshAccounts, routeLocalPlc, pdsLogin, PDS, SITE } from './helpers.mjs'

const [own, gst] = await freshAccounts(2)
const browser = await launch()
const logs = {}
let failed = false
async function page(name) {
  const ctx = await browser.newContext(); await routeLocalPlc(ctx)
  const p = await ctx.newPage(); logs[name] = []
  p.on('console', m => logs[name].push(`[${m.type()}] ${m.text()}`))
  p.on('pageerror', e => logs[name].push('[pageerror] ' + e.message))
  p.on('dialog', d => { logs[name].push('[dialog] ' + d.message()); d.accept() })
  return p
}
async function signIn(p, acct, button) {
  await p.click(button)
  await p.fill('#loginHandle', PDS)
  await p.click('#loginSubmitBtn')
  await pdsLogin(p, acct.handle, acct.pass)
  await p.waitForURL(/127\.0\.0\.1:8000/)
}
const has = (p, ...texts) => p.waitForFunction(ts => ts.every(t => document.querySelector('#editor').value.includes(t)), texts, { timeout: 40000 })
const inSpace = (p) => p.waitForFunction(() => /synced via a Bluesky space/.test(document.querySelector('#statusText').textContent), null, { timeout: 40000 })
function check(ok, what) { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed = true }
let pub = 0
const watch = setInterval(async () => {
  for (const d of [own.did, gst.did]) for (const c of ['com.austegard.pad.outbox', 'com.austegard.rtc.signal']) {
    const j = await (await fetch(`${PDS}/xrpc/com.atproto.repo.listRecords?repo=${d}&collection=${c}`)).json().catch(() => ({}))
    pub += (j.records || []).length
  }
}, 500)

try {
  const po = await page('owner')
  await po.goto(`${SITE}/bsky/pad.html`)
  await po.waitForFunction(() => /[?&]d=/.test(location.search))
  await po.fill('#editor', 'hello from the owner\n')
  await signIn(po, own, '#shareBtn')
  await po.waitForSelector('#shareLinkInput:visible', { timeout: 30000 })
  const link = await po.inputValue('#shareLinkInput')
  check(/[?&]d=/.test(po.url()) && /#k=/.test(po.url()), 'the pad URL and key survive the sign-in redirect')
  await inSpace(po)
  check(true, 'owner shares from the pad space')

  const pa = await page('anon')
  await pa.goto(link)
  await has(pa, 'hello from the owner')
  check(true, 'a signed-out guest reads the pad space')
  await pa.context().close()

  const pg = await page('guest')
  await pg.goto(link)
  await has(pg, 'hello from the owner')
  await signIn(pg, gst, '#joinBtn')
  await pg.waitForFunction(() => /Editing/.test(document.querySelector('#joinBtn').textContent), null, { timeout: 30000 })
  await pg.click('#editor'); await pg.keyboard.press('Control+End')
  await pg.keyboard.type('and hello from the guest\n')
  await has(po, 'hello from the guest')
  check(true, 'the owner sees the guest\'s edit')
  await pg.waitForFunction(() => /live/.test(document.querySelector('#joinBtn').textContent), null, { timeout: 30000 })
  check(true, 'live connection through the inboxes')
  await inSpace(pg)
  /* already signed in, the guest opens the link again: editing starts with no click */
  const pg2 = await pg.context().newPage()
  await pg2.goto(link)
  await pg2.waitForFunction(() => /Editing/.test(document.querySelector('#joinBtn').textContent), null, { timeout: 30000 })
  check(true, 'a signed-in guest opening the link is editing without a Join click')
  await pg2.close()
  await pg.waitForTimeout(7000)   /* the guest's throttled write */
  await pg.context().close(); await po.context().close()

  const pf = await page('fresh')
  await pf.goto(link)
  await has(pf, 'hello from the owner', 'hello from the guest')
  check(true, 'with nobody online, a fresh browser reads both edits from the space')
} catch (e) {
  console.log('FAIL ', e.message.split('\n')[0]); failed = true
  for (const [n, l] of Object.entries(logs)) console.log(`--- ${n}\n` + l.filter(x => /outbox|signed in|inbox|join|sharing|pageerror|error\]/i.test(x)).slice(-25).join('\n'))
}
clearInterval(watch)
check(pub === 0, 'no public pad or signal record during the run')
await browser.close()
process.exit(failed ? 1 : 0)
