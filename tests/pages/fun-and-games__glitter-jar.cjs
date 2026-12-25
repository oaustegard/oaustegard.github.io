// iOS asks for motion access; the answer is set before the page loads.
const ask = answer => new Function(`window.__asked = 0; for (const E of [window.DeviceOrientationEvent, window.DeviceMotionEvent]) E.requestPermission = () => { __asked++; return ${answer}; };`);
module.exports = {
  page: '/fun-and-games/glitter-jar.html',
  checks: [{
    name: 'glitter falls the way the phone is tilted, and a shake stirs it', phone: true, url: '/fun-and-games/glitter-jar.html?test',
    async run({ page, expect }) {
      await page.waitForFunction(() => window.__jar && performance.now() > 200);   // jolts in the first 120 ms after loading are ignored
      const tilt = (beta, gamma) => page.evaluate(([b, g]) => { dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: b, gamma: g })); return [__jar.st.tgx, __jar.st.tgy]; }, [beta, gamma]);
      let [x, y] = await tilt(90, 0); expect(x).toBeCloseTo(0, 5); expect(y).toBeCloseTo(1, 5);        // upright: down the screen
      [x, y] = await tilt(0, 90); expect(x).toBeCloseTo(1, 5); expect(y).toBeCloseTo(0, 5);            // on its right side: toward the right
      const [a, b] = await page.evaluate(() => { const a = __jar.st.agit; dispatchEvent(new DeviceMotionEvent('devicemotion', { acceleration: { x: 20, y: 0, z: 0 } })); return [a, __jar.st.agit]; });
      expect(b).toBeGreaterThan(a + 1);
      await page.click('#colour'); await expect(page.locator('#colour')).toHaveText('Colour: Gold');
    },
  }, {
    name: 'saying no to motion access does not read "Motion on"', phone: true, init: ask("Promise.resolve('denied')"),
    async run({ page, expect }) { await page.click('#motion'); await expect(page.locator('#motion')).toHaveText('Motion blocked'); },
  }, {
    name: 'a refused request does not read "Motion on" either', phone: true, init: ask("Promise.reject(new Error('NotAllowedError'))"),
    async run({ page, expect }) { await page.click('#motion'); await expect(page.locator('#motion')).toHaveText('Motion blocked'); },
  }, {
    name: 'saying yes reads "Motion on"', phone: true, init: ask("Promise.resolve('granted')"),
    async run({ page, expect }) { await page.click('#motion'); await expect(page.locator('#motion')).toHaveText('Motion on'); },
  }],
};
