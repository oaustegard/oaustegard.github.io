// A stand-in for Bluesky's Jetstream: each socket gets a post naming "Fjord Horse" five times a second.
const jetstream = async ({ ctx, page }) => {
  page.socks = [];
  await ctx.routeWebSocket(/jetstream.*\.bsky\.network/, ws => {
    const s = { ws, open: true }; page.socks.push(s);
    const send = () => ws.send(JSON.stringify({ kind: 'commit', did: 'did:plc:a', commit: { collection: 'app.bsky.feed.post', operation: 'create', record: { text: 'today Fjord Horse <img src=x onerror="window.__xss=1"> æøå', langs: ['no'] } } }));
    const timer = setInterval(send, 200);
    s.stop = () => { clearInterval(timer); s.open = false; };
    ws.onClose(() => s.stop());
  });
};
const open = page => page.socks.filter(s => s.open).length;
const sample = async ({ page, expect }) => {
  await page.click('text=CONNECT TO FIREHOSE');
  await expect(page.locator('button[draggable=true]')).toContainText('Fjord Horse');
};
module.exports = {
  page: '/bsky/bsky-zeitgeist.html',
  checks: [{
    name: 'finds a name in the firehose and counts posts about it',
    phone: true,
    before: jetstream,
    async run({ page, expect }) {
      await sample({ page, expect });
      await page.click('button[draggable=true]');
      await page.click('text=TRACK (1)');
      await page.click('text=LIVE FEED');
      await expect(page.locator('p', { hasText: '<img src=x' }).first()).toBeVisible();
      await expect(page.locator('.border-t-2 .text-xl')).not.toHaveText('0', { timeout: 9000 });
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }, {
    name: 'connects again after the connection drops',
    before: jetstream,
    async run({ page, expect }) {
      await sample({ page, expect });
      const s = page.socks[0]; s.stop(); await s.ws.close({ code: 1011 });
      await expect.poll(() => open(page), { timeout: 8000 }).toBe(1);
      await expect(page.locator('body')).toContainText('connected');
      await expect(page.locator('body')).not.toContainText('disconnected');
    },
  }, {
    name: 'PAUSE and reset close the firehose after tracking a topic',
    before: jetstream,
    async run({ page, expect, sleep }) {
      await sample({ page, expect });
      await page.click('button[draggable=true]');
      await page.click('text=TRACK (1)');
      await page.click('text=STOP TRACKING');
      await page.click('text=PAUSE');
      await expect.poll(() => open(page), { timeout: 4000 }).toBe(0);
      await expect(page.locator('body')).toContainText('disconnected');
      await page.click('text=↺');
      await sleep(1500);
      expect(open(page)).toBe(0);
    },
  }, {
    name: 'the public firehose still answers',
    live: true,
    async run({ page, expect }) {
      await page.click('text=CONNECT TO FIREHOSE');
      await expect(page.locator('body')).toContainText(/[1-9]\d*\s*POSTS/, { timeout: 12000 });
    },
  }],
};
