const ready = page => page.waitForFunction(() => activeTrajectories && getComputedStyle(document.getElementById('loading')).display === 'none', null, { timeout: 30000 });
const slide = (page, id, v) => page.evaluate(([id, v]) => { const e = document.getElementById(id); e.value = v; for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); }, [id, v]);
module.exports = {
  page: '/fun-and-games/eigentree.html',
  checks: [{
    name: 'moving Branches to 120 grows a tree with 120 branches that keeps turning',
    url: '/fun-and-games/eigentree.html?n=100&speed=0.006', timeout: 70000, viewport: { width: 400, height: 300 },
    async run({ page, expect, log }) {
      await ready(page);
      await page.evaluate(() => { const e = document.getElementById('nodes'); e.value = 120; e.dispatchEvent(new Event('input', { bubbles: true })); });
      const a = await page.evaluate(() => rotationAngle);
      await page.waitForFunction(a => rotationAngle > a, a, { timeout: 10000 });
      await slide(page, 'nodes', 120);
      await page.waitForFunction(() => activeTrajectories[0].length === 120, null, { timeout: 30000 });
      await ready(page);
      expect(await page.locator('#label-n').textContent()).toBe('Branches: 120');
      expect(page.url()).toContain('n=120');
      expect(log.filter(l => l.startsWith('pageerror'))).toEqual([]);
    },
  }, {
    name: 'pressing Regenerate three times does not make the tree spin faster',
    url: '/fun-and-games/eigentree.html?n=100&speed=0.006', timeout: 70000, viewport: { width: 400, height: 300 },
    async run({ page, expect }) {
      await ready(page);
      await page.evaluate(() => { const b = document.getElementById('regenerate'); b.click(); b.click(); b.click(); });
      await page.waitForFunction(() => document.getElementById('loading').style.display === 'block');
      await page.waitForTimeout(1500); await ready(page);
      const perFrame = await page.evaluate(() => new Promise(done => { let n = 0, a = 0; const f = () => { if (n === 0) a = rotationAngle; if (n++ === 6) return done((rotationAngle - a) / 6); requestAnimationFrame(f); }; requestAnimationFrame(f); }));
      expect(perFrame).toBeCloseTo(0.006, 4);
    },
  }, {
    name: 'clicking a star shows the eigenvalue of that star',
    url: '/fun-and-games/eigentree.html?n=100&speed=0', timeout: 70000, viewport: { width: 400, height: 300 },
    async run({ page, expect }) {
      await ready(page);
      const wrong = await page.evaluate(() => { let bad = 0; for (let j = 0; j < N; j++) { showBranchInfo(j); const shown = document.querySelectorAll('#info-content .eigenvalue')[1].textContent, v = activeTrajectories[steps][j]; if (parseFloat(shown).toFixed(4) !== v.re.toFixed(4)) bad++; } return bad; });
      expect(wrong).toBe(0);
    },
  }],
};
