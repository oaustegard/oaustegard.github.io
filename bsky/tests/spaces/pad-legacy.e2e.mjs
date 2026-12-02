// A pad shared before spaces, end to end on the local network (see net.mjs). Its text is a public
// com.austegard.pad.outbox record. The page must read it; a guest who joins before the owner has
// moved it must keep writing in public (a PDS takes a write into a space that does not exist and
// it is never read); once the owner shares again, both copies move into the pad space and the
// public records are deleted.
import { launch, freshAccounts, routeLocalPlc, pdsLogin, PDS, SITE } from './helpers.mjs'
import { seal, newKeyString, importKey } from '../../pad-outbox.js'
import * as Y from '../../yjs.vendor.mjs'

const C = 'com.austegard.pad.outbox'
const [own, gst] = await freshAccounts(2)
const docId = 'legacy' + Array.from(crypto.getRandomValues(new Uint8Array(8)), b => 'abcdefghijklmnopqrstuvwxyz234567'[b % 32]).join('')
const pubRecs = async (did) => ((await (await fetch(`${PDS}/xrpc/com.atproto.repo.listRecords?repo=${did}&collection=${C}`)).json()).records || [])
  .filter(r => r.uri.endsWith('/' + docId)).length

/* seed the old-style pad with an app-password session, as the old page wrote it */
const sess = await (await fetch(`${PDS}/xrpc/com.atproto.server.createSession`, { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ identifier: own.handle, password: own.pass }) })).json()
const keyString = newKeyString()
const doc = new Y.Doc(); doc.getText('content').insert(0, 'old pad text\n')
const sealed = await seal(await importKey(keyString), docId, Y.encodeStateAsUpdate(doc))
await fetch(`${PDS}/xrpc/com.atproto.repo.putRecord`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + sess.accessJwt },
  body: JSON.stringify({ repo: own.did, collection: C, rkey: docId, record: { $type: C, doc: docId, ...sealed, updatedAt: new Date().toISOString() } }) })
const link = `${SITE}/bsky/pad.html?d=${docId}&peer=${encodeURIComponent(own.did)}#k=${keyString}`

const browser = await launch()
const logs = {}
let failed = false
async function page(name) {
  const ctx = await browser.newContext(); await routeLocalPlc(ctx)
  const p = await ctx.newPage(); logs[name] = []
  p.on('console', m => logs[name].push(`[${m.type()}] ${m.text()}`))
  p.on('pageerror', e => logs[name].push('[pageerror] ' + e.message))
  p.on('dialog', d => d.accept())
  return p
}
async function signIn(p, acct, button) {
  await p.click(button); await p.fill('#loginHandle', PDS); await p.click('#loginSubmitBtn')
  await pdsLogin(p, acct.handle, acct.pass); await p.waitForURL(/127\.0\.0\.1:8000/)
}
const has = (p, ...texts) => p.waitForFunction(ts => ts.every(t => document.querySelector('#editor').value.includes(t)), texts, { timeout: 40000 })
const inSpace = (p) => p.waitForFunction(() => /synced via a Bluesky space/.test(document.querySelector('#statusText').textContent), null, { timeout: 40000 })
const until = async (fn, ms = 20000) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await new Promise(r => setTimeout(r, 500))) if (await fn()) return true; return false }
function check(ok, what) { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed = true }

try {
  const pg = await page('guest')
  await pg.goto(link)
  await has(pg, 'old pad text')
  check(true, 'the page reads a pad shared before spaces')
  await signIn(pg, gst, '#joinBtn')
  await pg.waitForFunction(() => /Editing/.test(document.querySelector('#joinBtn').textContent), null, { timeout: 30000 })
  await pg.click('#editor'); await pg.keyboard.press('Control+End'); await pg.keyboard.type('guest line 1\n')
  check(await until(async () => await pubRecs(gst.did) === 1), 'before the owner moves, the guest writes in public')

  const po = await page('owner')
  await po.goto(link)
  /* (the guest's public record is found through Constellation, which cannot see a local PDS) */
  await has(po, 'old pad text')
  await signIn(po, own, '#shareBtn')
  await inSpace(po)
  check(await until(async () => await pubRecs(own.did) === 0), 'the owner shares: pad space created, public copy deleted')

  await inSpace(pg)   /* the guest's next discovery finds the space */
  await pg.click('#editor'); await pg.keyboard.press('Control+End'); await pg.keyboard.type('guest line 2\n')
  check(await until(async () => await pubRecs(gst.did) === 0), 'the guest\'s next edit moves it into the space')
  await pg.waitForTimeout(6000)
  await pg.context().close(); await po.context().close()

  const pf = await page('fresh')
  await pf.goto(link)
  await has(pf, 'old pad text', 'guest line 1', 'guest line 2')
  check(true, 'a fresh browser reads everything from the space')
} catch (e) {
  console.log('FAIL ', e.message.split('\n')[0]); failed = true
  for (const [n, l] of Object.entries(logs)) console.log(`--- ${n}\n` + l.filter(x => /outbox|pageerror|error\]/i.test(x)).slice(-20).join('\n'))
}
await browser.close()
process.exit(failed ? 1 : 0)
