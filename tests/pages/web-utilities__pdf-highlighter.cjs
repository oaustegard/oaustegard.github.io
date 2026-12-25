// A one-page PDF with the word "marker" three times in the first paragraph and a second paragraph below.
const pdf = () => {
  const lines = ['The marker one, the marker two and the marker three are here', 'and this line ends the first paragraph.', 'Second paragraph starts here and also ends here.'];
  const stream = 'BT /F1 12 Tf 72 700 Td ' + lines.map(l => `(${l}) Tj 0 -20 Td`).join(' ') + ' ET';
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', `<</Length ${stream.length}>>stream\n${stream}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  let out = '%PDF-1.4\n'; const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  return Buffer.from(out + `xref\n0 6\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
};
const load = async page => {
  await page.waitForSelector('input[type=file]', { state: 'attached', timeout: 20000 });
  await page.setInputFiles('input[type=file]', { name: 'doc.pdf', mimeType: 'application/pdf', buffer: pdf() });
  await page.waitForSelector('.text-paragraph', { timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('.pdf-page canvas'));
};
// Select from the nth `from` to the end of the first `to` after it, then release the mouse (or fire the touch events).
const select = (page, from, nth, to, touch) => page.evaluate(([from, nth, to, touch]) => {
  const root = document.querySelector('.selectable-text'), w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
  const all = nodes.map(n => n.data).join('');
  const point = pos => { for (const n of nodes) { if (pos <= n.data.length) return [n, pos]; pos -= n.data.length; } };
  let a = -1; for (let i = 0; i < nth; i++) a = all.indexOf(from, a + 1);
  const b = all.indexOf(to, a) + to.length, r = document.createRange();
  r.setStart(...point(a)); r.setEnd(...point(b));
  if (touch) root.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
  getSelection().removeAllRanges(); getSelection().addRange(r);
  if (!touch) root.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
}, [from, nth, to, touch]);
const marks = page => page.evaluate(() => [...document.querySelectorAll('.highlighted-text')].map(e => {
  const p = e.closest('.text-paragraph'), r = document.createRange(); r.selectNodeContents(p); r.setEndBefore(e); return [r.toString().length, e.textContent];
}));

module.exports = {
  page: '/web-utilities/pdf-highlighter.html',
  checks: [{
    name: 'highlighting the third "marker" marks that one, not the first two',
    async run({ page, expect }) {
      await load(page);
      await select(page, 'marker', 3, 'marker');
      await expect.poll(() => marks(page)).toEqual([[39, 'marker']]);
    },
  }, {
    name: 'a selection across two paragraphs shows, overlaps do not repeat text, and the export has both',
    async run({ page, expect }) {
      await load(page);
      const before = await page.textContent('.selectable-text');
      await select(page, 'three', 1, 'Second paragraph');
      await expect.poll(async () => (await marks(page)).length).toBeGreaterThan(1);
      await page.keyboard.press('r');
      await select(page, 'marker', 3, 'three');
      await expect(page.locator('text=Red: 1')).toBeVisible();
      expect(await page.textContent('.selectable-text')).toBe(before);
      const [d] = await Promise.all([page.waitForEvent('download'), page.click('text=Export')]);
      const data = JSON.parse(require('fs').readFileSync(await d.path(), 'utf8'));
      expect(data.highlightsByPage[1].map(h => [h.color, h.text.replace(/\s+/g, ' ')])).toEqual([
        ['green', 'three are here and this line ends the first paragraph. Second paragraph'], ['red', 'marker three']]);
    },
  }, {
    name: 'on a phone the text panel is on screen and a touch selection can be highlighted',
    phone: true,
    async run({ page, expect }) {
      await load(page);
      const box = await page.locator('.text-container').boundingBox();
      expect(box.x + box.width).toBeLessThanOrEqual(394);
      await select(page, 'marker', 2, 'marker', true);
      await page.locator('text=Highlight selection').tap();
      await expect.poll(() => marks(page)).toEqual([[20, 'marker']]);
    },
  }],
};
