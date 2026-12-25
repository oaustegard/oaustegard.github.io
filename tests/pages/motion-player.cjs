// Motion Player with YouTube's iframe API replaced by a stub, so no video is loaded.
const YT = `window.YT = { Player: class { constructor(host, o) { window.__yt = { id: o.videoId, calls: [] };
  const f = document.createElement('div'); f.id = 'yt-frame'; host.replaceWith(f);
  for (const m of ['playVideo','pauseVideo','unMute','mute','setVolume','seekTo','loadModule','unloadModule']) this[m] = (...a) => { window.__yt.calls.push([m, ...a]); };
  this.getCurrentTime = () => 42; this.destroy = () => f.remove(); setTimeout(() => o.events.onReady(), 0); } } }; onYouTubeIframeAPIReady();`;
const before = ({ mock }) => mock('https://www.youtube.com/iframe_api', { contentType: 'text/javascript', body: YT });
const ID = 'dQw4w9WgXcQ';

module.exports = {
  page: '/motion-player/index.html',
  checks: [{
    name: 'plays the video behind every kind of YouTube link and says so when a link has none',
    before,
    async run({ page, expect }) {
      const ids = await page.evaluate(async id => { const { extractVideoId: x } = await import('./app.js'); return [
        id, `https://www.youtube.com/watch?v=${id}&t=30s`, `https://youtu.be/${id}?si=abc`, `youtube.com/shorts/${id}`, `https://m.youtube.com/watch?app=desktop&v=${id}`,
        `https://music.youtube.com/watch?v=${id}`, `https://www.youtube.com/live/${id}?feature=share`, `https://www.youtube.com/embed/${id}`,
        'https://example.com/watch?v=' + id, 'https://youtube.com.evil.example/watch?v=' + id, 'javascript:alert(1)', 'https://youtu.be/'].map(x); }, ID);
      expect(ids).toEqual([...Array(8).fill(ID), null, null, null, null]);
      await page.locator('#url-input').fill('https://vimeo.com/1');
      await page.locator('#play-btn').click();
      await expect(page.locator('#landing-error')).toBeVisible();
      await page.locator('#url-input').fill(`https://youtu.be/${ID}`);
      await page.locator('#play-btn').click();
      await page.waitForFunction(() => window.__yt);
      expect(await page.evaluate(() => window.__yt.id)).toBe(ID);
      await expect(page).toHaveURL(new RegExp('[?]v=' + ID));
      await page.locator('#btn-settings').click();
      await page.locator('#setting-sensitivity').fill('1.7');
      await page.locator('#settings-close').click();
      await page.locator('#btn-home').click();
      await page.reload();
      await expect(page.locator('#recents-list li')).toHaveCount(1);
      await page.locator('#recents-list li').click();
      await page.locator('#btn-settings').click();
      await expect(page.locator('#setting-sensitivity-val')).toHaveText('1.7');
    },
  }, {
    name: 'on an iPhone the first tap on the video brings up the motion permission prompt',
    phone: true, url: '/motion-player/index.html?v=' + ID, before,
    /* iOS rejects requestPermission() unless a tap is being handled; Chromium's user activation follows the same rule */
    init: () => { window.__asked = []; DeviceOrientationEvent.requestPermission = () => { const ok = navigator.userActivation.isActive; window.__asked.push(ok); return ok ? Promise.resolve('granted') : Promise.reject(new DOMException('Requesting device orientation access requires a user gesture to prompt', 'NotAllowedError')); }; },
    async run({ page, expect }) {
      await page.waitForFunction(() => window.__yt);
      await expect(page.locator('#btn-motion')).toHaveAttribute('aria-pressed', 'false');
      await page.touchscreen.tap(195, 400);
      await page.waitForFunction(() => window.__asked.length);
      expect(await page.evaluate(() => window.__asked)).toEqual([true]);
      await expect(page.locator('#btn-motion')).toHaveAttribute('aria-pressed', 'true');
      /* turning the phone pans the picture */
      await page.evaluate(() => { for (let i = 0; i < 60; i++) window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: Math.min(i, 12), beta: 90, gamma: 0 })); });
      await page.waitForFunction(() => Math.abs(parseFloat(document.getElementById('yt-wrapper').style.getPropertyValue('--tx'))) > 50);
    },
  }, {
    name: 'on a computer without a motion sensor, motion switches itself off again and says why',
    init: 'delete DeviceOrientationEvent.requestPermission; delete DeviceMotionEvent.requestPermission;', url: '/motion-player/index.html?v=' + ID, before,
    async run({ page, expect }) {
      await page.waitForFunction(() => window.__yt);
      await expect(page.locator('#btn-motion')).toHaveAttribute('aria-pressed', 'true');
      /* what desktop Chrome sends when there is no sensor */
      await page.evaluate(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: null, beta: null, gamma: null })));
      await expect(page.locator('#toast')).toContainText('No motion data');
      await expect(page.locator('#btn-motion')).toHaveAttribute('aria-pressed', 'false');
    },
  }, {
    name: 'after YouTube could not be reached, trying again works without a reload',
    async before({ mock, page }) { page.tries = 0; await page.route('https://www.youtube.com/iframe_api', r => page.tries++ ? r.fulfill({ contentType: 'text/javascript', body: YT }) : r.abort()); },
    async run({ page, expect }) {
      await page.locator('#url-input').fill(ID);
      await page.locator('#play-btn').click();
      await expect(page.locator('#player-error')).toContainText('Could not reach YouTube');
      await page.locator('#btn-home').click();
      await page.locator('#play-btn').click();
      await page.waitForFunction(() => window.__yt);
      await expect(page.locator('#player-error')).toBeHidden();
    },
  }, {
    name: 'going Home before the player has loaded does not leave the first video in place of the next',
    async before({ page }) { await page.route('https://www.youtube.com/iframe_api', async r => { await new Promise(f => setTimeout(f, 1500)); await r.fulfill({ contentType: 'text/javascript', body: YT.replace('window.__yt = {', '(window.__made ||= []).push(o.videoId); window.__yt = {') }); }); },
    async run({ page, expect }) {
      await page.locator('#url-input').fill(ID);
      await page.locator('#play-btn').click();
      await page.locator('#btn-home').click();
      await page.locator('#url-input').fill('jNQXAC9IVRw');
      await page.locator('#play-btn').click();
      await page.waitForFunction(() => window.__yt);
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => window.__made)).toEqual(['jNQXAC9IVRw']);
    },
  }],
};
