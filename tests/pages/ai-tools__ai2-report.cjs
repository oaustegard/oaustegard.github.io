const cite = (id, title) => ({ id, paper: { corpusId: 1234, title, year: 2024, venue: 'NeurIPS', nCitations: 7, authors: [{ name: 'Kåre Ås' }, { name: 'B. Li' }] } });
const tag = id => `<Paper corpusId="1234" paperTitle="${id}" isShortName></Paper>`;
const report = { type: 'Survey of <T5>', sections: [
  { title: "What's new?", tldr: 'Short & sweet.', text: `First ${tag('(Ås et al., 2024)')}. <Model name="Anthropic" version="claude">\n\nWhen a < b, <img src=x onerror="window.__xss=1"> 🫐`, citations: [cite('(Ås et al., 2024)', 'P(A<B) in practice')] },
  { title: 'Methods', text: `Second ${tag('(Li, 2023)')}`, citations: [cite('(Li, 2023)', 'Methods paper')] },
] };
const upload = (page, name, text) => page.setInputFiles('input[type=file]', { name, mimeType: 'application/json', buffer: Buffer.from(text) });
const save = async (page, button) => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(`text=${button}`)]); return require('fs').readFileSync(await d.path(), 'utf8'); };

module.exports = {
  page: '/ai-tools/ai2-report.html',
  checks: [{
    name: 'a report shows its sections, and each citation link goes to its own section',
    async run({ page, expect, sleep }) {
      await upload(page, 'report.json', JSON.stringify(report));
      await expect(page.locator('.section h3')).toHaveText(["What's new?", 'Methods']);
      await expect(page.locator('.section-content p').nth(1)).toHaveText('When a < b, <img src=x onerror="window.__xss=1"> 🫐');
      await expect(page.locator('.section-content')).not.toContainText(['Model name']);
      for (const sel of ['.citation-ref', '.toc-link']) for (const i of [0, 1]) {
        const target = (await page.locator(sel).nth(i).getAttribute('href')).slice(1);
        const at = await page.evaluate(id => { const e = document.getElementById(id); return e && [...document.querySelectorAll('.section')].findIndex(s => s.contains(e)); }, target);
        expect(at, `${sel} ${i}`).toBe(i);
      }
      await sleep(300);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }, {
    name: 'the HTML and Markdown exports hold the same text and working links',
    async run({ page, expect }) {
      await upload(page, 'report.json', JSON.stringify(report));
      const md = await save(page, 'Export as Markdown');
      expect(md).toContain("- [What's new?](#whats-new)");
      expect(md).toContain('First (Ås et al., 2024).');
      expect(md).toContain('1. **(Li, 2023)** - Methods paper (2024) by Kåre Ås, B. Li in NeurIPS (7 citations)');
      const html = await save(page, 'Export as HTML');
      const seen = await page.evaluate(h => { const d = new DOMParser().parseFromString(h, 'text/html'); const ids = [...d.querySelectorAll('[id]')].map(e => e.id);
        return { h1: d.querySelector('h1').textContent, cited: d.querySelector('.citation-item').textContent, img: d.querySelectorAll('img').length, unique: new Set(ids).size === ids.length,
          dead: [...d.querySelectorAll('a[href^="#"]')].filter(a => !d.getElementById(a.getAttribute('href').slice(1))).length }; }, html);
      expect(seen).toMatchObject({ h1: 'Survey of <T5>', img: 0, unique: true, dead: 0 });
      expect(seen.cited).toContain('P(A<B) in practice');
    },
  }, {
    name: 'a truncated file and JSON that is not a report both give a message',
    async run({ page, expect, sleep }) {
      const said = []; page.on('dialog', d => { said.push(d.message()); d.dismiss(); });
      await upload(page, 'cut.json', JSON.stringify(report).slice(0, 200)); await sleep(300);
      await upload(page, 'other.json', '{"hello": 1}'); await sleep(300);
      expect(said.length).toBe(2);
      expect(said[1]).toContain('not a research report');
      await expect(page.locator('.drop-zone')).toBeVisible();
    },
  }],
};
