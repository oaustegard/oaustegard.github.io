// Sky Mixtape with a mix already in this browser's storage, so the 12 MB language model is not needed.
const X = '<img src=x onerror="window.__xss=1">';
const seed = x => {
  if (localStorage.getItem('mx.lastMix')) return;
  const base = Array(266).fill(0); base[0] = 1; base[21] = 0.9; base[13] = 0.5; base[105] = 0.4;
  localStorage.setItem('mx.lastMix', JSON.stringify({ source: { kind: 'keywords', query: x }, base, muted: [], seed: 7, title: 'Sky Mixtape: ' + x, createdAt: '2026-12-01T12:00:00Z',
    evidence: { joyful: [{ text: x, z: 2 }] }, picks: [{ index: 0, why: 'joyful' }, { index: 1, why: 'joyful' }, { index: 2, why: 'joyful' }] }));
  localStorage.setItem('mx.yt', JSON.stringify({ access: 'fake-token', exp: Date.now() + 3e6 }));
};
const wav = seconds => { const n = 8000 * seconds, b = Buffer.alloc(44 + n, 128); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); return b; };
const deezer = async ({ mock }) => {
  await mock('https://api.deezer.com/track/**', r => ({ contentType: 'text/javascript', body: `${new URL(r.url()).searchParams.get('callback')}({"preview":"https://cdn.test/a.wav"})` }));
  await mock('https://cdn.test/a.wav', { contentType: 'audio/wav', body: wav(20) });
};
module.exports = {
  page: '/bsky/sky-mixtape/index.html',
  checks: [{
    name: 'the last mix comes back, a rating sticks after a reload and dropping a tag makes a new list',
    init: `(${seed})(${JSON.stringify(X)})`,
    async run({ page, expect }) {
      await expect(page.locator('ol.tracks li')).toHaveCount(3);
      await expect(page.locator('ol.tracks li').first()).toContainText("Can't Hold Us");
      await expect(page.locator('#mixTitle')).toHaveText(X);
      await page.locator('[data-tag="joyful"]').click();
      await expect(page.locator('#evidence blockquote')).toHaveText(X);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
      await page.locator('[data-up="0"]').click();
      await page.reload();
      await expect(page.locator('[data-up="0"]')).toHaveAttribute('aria-pressed', 'true');
      await page.locator('[data-mute="joyful"]').click();
      await expect(page.locator('ol.tracks li')).toHaveCount(25);
      await expect(page.locator('.note.muted')).toContainText('Joyful');
    },
  }, {
    name: 'on an iPhone one tap on a song plays its preview',
    phone: true, before: deezer,
    /* iOS: play() outside a tap is refused until a tap has called play() or load() on that same element */
    init: `(${seed})("rain"); (${() => {
      const P = HTMLMediaElement.prototype, touched = new WeakSet(), tapped = () => !!window.event && window.event.type === 'click' && window.event.isTrusted;
      const { play, load } = P;
      P.load = function () { if (tapped()) touched.add(this); return load.call(this); };
      P.play = function () { if (tapped()) touched.add(this); return touched.has(this) ? play.call(this) : Promise.reject(new DOMException('The request is not allowed by the user agent', 'NotAllowedError')); };
    }})()`,
    async run({ page, expect }) {
      await page.locator('ol.tracks li').nth(1).locator('.tt').tap();
      await expect(page.locator('#tpTitle')).toContainText('Sweet Dreams');
      await expect(page.locator('#tpPlay')).toHaveAttribute('aria-label', 'Pause');
      await page.locator('#tpNext').tap();
      await expect(page.locator('#tpTitle')).toHaveText('Another Love');
      await expect(page.locator('#tpPlay')).toHaveAttribute('aria-label', 'Pause');
    },
  }, {
    name: '“Disconnect Spotify and Google” forgets the Google sign-in too',
    init: `(${seed})("rain")`,
    async run({ page, expect }) {
      await expect(page.locator('ol.tracks li')).toHaveCount(3);
      await page.locator('#settings summary').click();
      await page.locator('#forgetServices').click();
      await expect(page.locator('#jstatus')).toHaveText('Disconnected.');
      expect(await page.evaluate(() => localStorage.getItem('mx.yt'))).toBeNull();
    },
  }, {
    name: 'keywords become a 25-song mix with the language model on the CPU',
    live: true, timeout: 90000, url: '/bsky/sky-mixtape/index.html?engine=cpu',
    async run({ page, expect }) {
      await page.locator('#tabWords').click();
      await page.locator('#keywords').fill('rainy ferry crossing, coffee, quiet optimism');
      await page.locator('#goBtn').click();
      await expect(page.locator('ol.tracks li')).toHaveCount(25, { timeout: 80000 });
      await expect(page.locator('#tagChips')).toContainText(/rain/i);
    },
  }],
};
