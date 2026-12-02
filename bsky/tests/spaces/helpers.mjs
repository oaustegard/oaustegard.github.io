// Helpers for the spaces end-to-end tests (see net.mjs for how to run them).
import { createRequire } from 'node:module'
export const { chromium } = createRequire(import.meta.url)('playwright')
export const PDS = 'http://localhost:2583'
export const SITE = 'http://127.0.0.1:8000'
/* Chromium otherwise blocks a page on 127.0.0.1 from calling the PDS on localhost */
export const launch = () => chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'] })

/** Fresh accounts on the local PDS: [{ name, handle, did, pass }]. */
export async function freshAccounts(n) {
  const out = []
  for (let i = 0; i < n; i++) {
    const name = 'u' + Math.random().toString(36).slice(2, 9)
    const r = await fetch(PDS + '/xrpc/com.atproto.server.createAccount', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ handle: name + '.test', email: name + '@test.com', password: name + '-pass' }) })
    const j = await r.json()
    if (!r.ok) throw new Error('createAccount ' + r.status + ' ' + JSON.stringify(j))
    out.push({ name, handle: name + '.test', did: j.did, pass: name + '-pass' })
  }
  return out
}

/** Route plc.directory to the local PLC, and answer the public AppView with 404 (handles fall back to DIDs). */
export async function routeLocalPlc(ctx) {
  await ctx.route('https://plc.directory/**', async route => {
    const u = new URL(route.request().url())
    const r = await fetch('http://localhost:2582' + u.pathname)
    route.fulfill({ status: r.status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: await r.text() })
  })
  await ctx.route('https://public.api.bsky.app/**', route => route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }))
}
/** On the PDS's OAuth pages: sign in as `user` and approve. */
export async function pdsLogin(page, user, pass, shot) {
  await page.waitForURL(/localhost:2583/, { timeout: 30000 })
  await page.waitForLoadState('networkidle')
  if (shot) await page.screenshot({ path: shot + '-1.png' })
  const signin = page.getByRole('button', { name: /^sign in$/i })
  if (await signin.count()) { await signin.first().click(); await page.waitForTimeout(800) }
  const id = page.locator('input[name="username"], input[autocomplete="username"], input[type="text"]').first()
  if (await id.isEditable()) await id.fill(user)
  await page.locator('input[type="password"]').first().fill(pass)
  await page.getByRole('button', { name: /sign in|next|log in/i }).last().click()
  await page.waitForTimeout(2000)
  if (shot) await page.screenshot({ path: shot + '-2.png', fullPage: true })
  if (shot) console.log('consent text:', (await page.textContent('body')).replace(/\s+/g, ' ').slice(0, 600))
  const accept = page.getByRole('button', { name: /accept|authorize|allow/i })
  if (await accept.count()) await accept.first().click()
}
