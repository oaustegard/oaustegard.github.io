const fs = require('fs');
const pdf = (rotations, n = rotations.length) => {
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Kids[${rotations.map((_, i) => `${4 + 2 * i} 0 R`).join(' ')}]/Count ${n}>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  rotations.forEach((r, i) => {
    const c = `BT /F1 14 Tf 72 700 Td (Page number ${i + 1} text) Tj 0 -30 Td (A second line on the page) Tj ET`;
    objs.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Rotate ${r}/Contents ${5 + 2 * i} 0 R/Resources<</Font<</F1 3 0 R>>>>>>`, `<</Length ${c.length}>>stream\n${c}\nendstream`);
  });
  let out = '%PDF-1.4\n'; const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  return Buffer.from(out + `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
};
const compress = async (page, name, buffer) => {
  await page.waitForFunction(() => /Drop or select|Success|Unable|Error/.test(document.querySelector('#progress').textContent), null, { timeout: 30000 });
  await page.setInputFiles('#fileIn', { name, mimeType: 'application/pdf', buffer });
  await page.waitForFunction(n => document.querySelector('#file-info').textContent.includes(n), name);
  await page.click('#compress-btn');
  await page.waitForFunction(() => /Success|Unable|Error/.test(document.querySelector('#progress').textContent) && !document.querySelector('#compress-btn').disabled, null, { timeout: 30000 });
};

module.exports = {
  page: '/web-utilities/pdf-compressor.html',
  checks: [{
    name: 'every page comes through in order, the right way up, with its text and the file name',
    timeout: 60000,
    async run({ page, expect }) {
      await compress(page, 'Blåbær.pdf', pdf([90, 0, 90, 90, 270]));
      const [d] = await Promise.all([page.waitForEvent('download'), page.click('#download')]);
      expect(await page.getAttribute('#download', 'download')).toBe('Blåbær-compressed.pdf');
      const bytes = [...fs.readFileSync(await d.path())];
      const got = await page.evaluate(async b => {
        await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
        pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        const doc = await pdfjsLib.getDocument({ data: new Uint8Array(b) }).promise, out = [];
        for (let i = 1; i <= doc.numPages; i++) {
          const p = await doc.getPage(i), v = p.getViewport({ scale: 1 }), items = (await p.getTextContent()).items;
          // the way the text runs on the page as shown, whether that is stored as /Rotate or drawn turned
          const [x, y] = pdfjsLib.Util.transform(v.transform, items[0].transform);
          out.push([(Math.round(Math.atan2(y, x) * 180 / Math.PI) + 360) % 360, v.width > v.height, items.map(t => t.str).join(' ').replace(/\s+/g, ' ').trim()]);
        }
        return out;
      }, bytes);
      expect(got).toEqual([90, 0, 90, 90, 270].map((r, i) => [r, r % 180 === 90, `Page number ${i + 1} text A second line on the page`]));
    },
  }, {
    name: 'a file it cannot read gives a message, not a blank PDF, even right after a good one',
    timeout: 60000,
    async run({ page, expect }) {
      await compress(page, 'good.pdf', pdf([0]));
      await expect(page.locator('#download')).toBeVisible();
      await compress(page, 'broken.pdf', Buffer.from('%PDF-1.7\nnot really a pdf\n' + 'x'.repeat(3000)));
      await expect(page.locator('#progress')).toContainText('could not be read');
      await expect(page.locator('#download')).toBeHidden();
    },
  }, {
    name: 'a file name with HTML in it is shown as text',
    async run({ page, expect, sleep }) {
      await page.waitForFunction(() => /Drop or select/.test(document.querySelector('#progress').textContent), null, { timeout: 30000 });
      await page.setInputFiles('#fileIn', { name: '<img src=x onerror="window.__xss=1">.pdf', mimeType: 'application/pdf', buffer: pdf([0]) });
      await expect(page.locator('#file-info')).toContainText('<img src=x');
      await sleep(300);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }],
};
