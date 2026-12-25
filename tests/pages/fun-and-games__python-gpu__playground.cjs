const URL_ = '/fun-and-games/python-gpu/playground.html?px=20000';
const DRAFT = 'python-gpu-playground:draft', RUNNING = 'python-gpu-playground:running';
const kernel = (body) => `from pykernel import kernel\n\n\n@kernel\ndef k(gid: int, out: list[float], w: int):\n${body}`;
const MINE = kernel('    out[gid] = 0.25  # mine\n'), THEIRS = kernel('    out[gid] = 0.75  # theirs\n');
const status = (page) => page.locator('#check');
const compiled = (page, expect) => expect(status(page)).toContainText('✓ compiled', { timeout: 12000 });

module.exports = {
  page: '/fun-and-games/python-gpu/playground.html',
  checks: [{
    name: 'compiles the example, and a mistake names its line and keeps the last good program',
    url: URL_,
    async run({ page, expect }) {
      await expect(status(page)).toHaveText('✓ compiled: plasma()', { timeout: 12000 });
      await page.fill('#src', kernel('    out[gid] = 2.0 ** 3\n'));
      await page.click('#run');
      await expect(status(page)).toContainText('line 6: unsupported node Pow: use a*a for squares');
      await expect(page.locator('#errbar')).toBeVisible();
      await expect(page.locator('#wtabs')).toHaveText('plasma()');
    },
  }, {
    name: 'for _ in range(n) and pow() of a negative number work as in Python',
    url: URL_,
    async run({ page, expect }) {
      await compiled(page, expect);
      const got = await page.evaluate(async (src) => {
        const { translateModule } = await import('./pykernel.js');
        const { initGPU, storage, Kernel, readback } = await import('./pk-runtime.js');
        const { device } = await initGPU(), [m] = translateModule(src), out = storage(device, 5);
        const k = await Kernel.create(device, { manifest: m.spec.manifest(), wgsl: m.spec.wgsl }, 'k');
        k.set({ w: 5 }).run({ out }, 5);
        return [...await readback(device, out)].map((v) => Math.round(v * 1000) / 1000);
      }, kernel('    s = 0\n    for _ in range(3):\n        s += 100\n    out[gid] = s + pow(gid - 2, 3)\n'));
      expect(got).toEqual([292, 299, 300, 301, 308]);
    },
  }, {
    name: 'a program that never finished is not started again on the next visit',
    url: URL_,
    init: `if (!sessionStorage.seen) { sessionStorage.seen = 1; localStorage.setItem('${DRAFT}', ${JSON.stringify(MINE)}); localStorage.setItem('${RUNNING}', ${JSON.stringify(MINE)}); }`,
    async run({ page, expect }) {
      await expect(status(page)).toContainText('not started', { timeout: 12000 });
      await expect(page.locator('#src')).toHaveValue(MINE);
      await page.click('#run');
      await compiled(page, expect);
      await page.waitForFunction((k) => localStorage.getItem(k) === null, RUNNING, { timeout: 8000 });
    },
  }, {
    name: 'edits made after pressing Share survive a reload',
    url: URL_,
    async run({ page, expect }) {
      await compiled(page, expect);
      await page.fill('#src', MINE);
      await page.click('#share');
      await page.waitForFunction(() => location.hash.startsWith('#code='));
      await page.fill('#src', THEIRS);
      await page.waitForTimeout(400);
      await page.reload();
      await compiled(page, expect);
      await expect(page.locator('#src')).toHaveValue(THEIRS);
    },
  }, {
    name: 'opening a link does not overwrite the visitor\'s own program',
    url: URL_,
    async run({ page, expect }) {
      await compiled(page, expect);
      await page.fill('#src', THEIRS);
      await page.click('#share');
      await page.waitForFunction(() => location.hash.startsWith('#code='));
      const link = page.url();
      await page.evaluate(([k, v]) => localStorage.setItem(k, v), [DRAFT, MINE]);
      await page.goto('about:blank');
      await page.goto(link);
      await compiled(page, expect);
      await expect(page.locator('#src')).toHaveValue(THEIRS);
      await page.waitForTimeout(400);
      expect(await page.evaluate((k) => localStorage.getItem(k), DRAFT)).toBe(MINE);
    },
  }],
};
