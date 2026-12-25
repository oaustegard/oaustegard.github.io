const pdf = (pages, rotate = 0) => {
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Kids[${pages.map((_, i) => `${4 + 2 * i} 0 R`).join(' ')}]/Count ${pages.length}>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>'];
  pages.forEach((lines, i) => {
    const c = lines.map(([x, y, t]) => `BT /F1 11 Tf ${x} ${y} Td (${t}) Tj ET`).join('\n');
    objs.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Rotate ${rotate}/Contents ${5 + 2 * i} 0 R/Resources<</Font<</F1 3 0 R>>>>>>`, `<</Length ${c.length}>>stream\n${c}\nendstream`);
  });
  let out = '%PDF-1.4\n'; const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  return Buffer.from(out + `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`, 'latin1');
};
const extract = async (page, name, buffer) => {
  await page.setInputFiles('#fileIn', { name, mimeType: 'application/pdf', buffer });
  await page.click('#extract-btn');
  await page.waitForFunction(() => /Extracted \d/.test(document.querySelector('#progress').textContent), null, { timeout: 20000 });
  return page.textContent('#text-output');
};
const PAYLOAD = '<img src=x onerror="window.__xss=1">';

module.exports = {
  page: '/web-utilities/pdf-text-extractor.html',
  checks: [{
    name: 'two columns read left then right, æøå survives, and all pages come out in order',
    async run({ page, expect }) {
      const rows = Array.from({ length: 20 }, (_, i) => 700 - i * 14);
      const columns = [...rows.map((y, i) => [330, y, `right ${i + 1} words in the second column`]), ...rows.map((y, i) => [60, y, `left ${i + 1} words in the first column`])];
      const text = await extract(page, 'paper.pdf', pdf([columns, [[72, 700, 'Bl\xe5b\xe6r p\xe5 \xd8ya']], [[72, 700, 'third page']]]));
      const order = ['left 1 ', 'left 20 ', 'right 1 ', 'right 20 ', 'Blåbær på Øya', 'third page'].map(s => text.indexOf(s));
      expect(order.every(i => i > 0)).toBe(true);
      expect(order).toEqual([...order].sort((a, b) => a - b));
      const [d] = await Promise.all([page.waitForEvent('download'), page.click('#download-btn')]);
      expect(d.suggestedFilename()).toBe('paper-extracted.md');
    },
  }, {
    name: 'pages shown sideways or upside down keep their lines in order',
    async run({ page, expect }) {
      for (const r of [90, 180, 270]) {
        const text = await extract(page, `r${r}.pdf`, pdf([[[72, 700, 'First line'], [72, 680, 'Second line'], [72, 660, 'Third line']]], r));
        expect(text).toContain('First line\nSecond line\nThird line');
        await page.click('#new-pdf-btn');
      }
    },
  }, {
    name: 'HTML in the ?url= and ?pages= of a link is shown as text',
    url: '/web-utilities/pdf-text-extractor.html?url=' + encodeURIComponent('https://austegard.com/x/' + PAYLOAD),
    async run({ page, expect, sleep, mock }) {
      await expect(page.locator('#file-info')).toContainText('<img src=x');
      await sleep(300);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
      await page.fill('#page-range', '1, ' + PAYLOAD);
      await extract(page, PAYLOAD + '.pdf', pdf([[[72, 700, 'Hello']]]));
      await sleep(300);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }],
};
