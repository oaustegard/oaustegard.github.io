// Exports are read back with pdf-lib in a second page load of the tool's own library and with pdf.js text extraction.
const fs = require('fs');
const build = body => { // objects 1..n from strings, returns a PDF file
  let out = '%PDF-1.5\n'; const at = [];
  body.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  return Buffer.from(out + `xref\n0 ${body.length + 1}\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${body.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`, 'latin1');
};
const ap = s => `<</Type/XObject/Subtype/Form/BBox[0 0 16 16]/Length ${s.length}>>stream\n${s}\nendstream`;
const box = (y, on) => `<</Type/Annot/Subtype/Widget/Rect[100 ${y} 116 ${y + 16}]/Parent 6 0 R/AS/Off/F 4/P 3 0 R/AP<</N<</Off 7 0 R/${on} 8 0 R>>>>>>`;
const form = () => build([
  '<</Type/Catalog/Pages 2 0 R/AcroForm<</Fields[6 0 R 12 0 R 13 0 R 14 0 R]/DA(/Helv 0 Tf 0 g)/DR<</Font<</Helv 5 0 R>>>>>>>>',
  '<</Type/Pages/Kids[3 0 R]/Count 1>>',
  '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 5 0 R>>>>/Annots[9 0 R 10 0 R 11 0 R 12 0 R 13 0 R 14 0 R]/Contents 4 0 R>>',
  '<</Length 44>>stream\nBT /F1 12 Tf 100 740 Td (Form page) Tj ET   \nendstream',
  '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>',
  '<</FT/Btn/T(status)/V/Off/Kids[9 0 R 10 0 R 11 0 R]>>',
  ap('0.5 0.5 15 15 re S'), ap('0.5 0.5 15 15 re S 2 2 m 14 14 l S'),
  box(700, 'Single'), box(670, 'Married'), box(640, 'Widowed'),
  '<</Type/Annot/Subtype/Widget/FT/Tx/T(name)/V()/DA(/Helv 11 Tf 0 g)/Rect[100 500 300 520]/F 4/P 3 0 R>>',
  '<</Type/Annot/Subtype/Widget/FT/Ch/Ff 131072/T(country)/V(NO)/Opt[[(NO)(Norway)][(GR)(Greece)]]/DA(/Helv 11 Tf 0 g)/Rect[100 460 300 480]/F 4/P 3 0 R>>',
  '<</Type/Annot/Subtype/Widget/FT/Tx/T(city)/V()/DA(/Helv 11 Tf 0 g)/Rect[100 420 300 440]/F 4/P 3 0 R>>',
]);
const open = async (page, buffer, name = 'form.pdf') => {
  await page.setInputFiles('#file', { name, mimeType: 'application/pdf', buffer });
  await page.waitForFunction(n => document.title.startsWith(n), name);
  await page.waitForSelector('.page canvas');
};
const save = async page => {
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('#saveBtn')]);
  return { name: d.suggestedFilename(), bytes: [...fs.readFileSync(await d.path())] };
};
const read = (page, bytes) => page.evaluate(async bytes => {
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise, p = await pdf.getPage(1);
  const doc = await PDFLib.PDFDocument.load(new Uint8Array(bytes));
  const vals = {}; for (const f of doc.getForm().getFields()) { const v = f.acroField.V(); vals[f.getName()] = v?.decodeText ? v.decodeText() : String(v ?? ''); }
  const ops = await p.getOperatorList();
  return { pages: pdf.numPages, vals, text: (await p.getTextContent()).items.map(i => ({ s: i.str, x: i.transform[4], y: i.transform[5] })),
    ann: (await p.getAnnotations()).map(a => [a.fieldName, a.fieldValue]), images: ops.fnArray.filter(f => f === pdfjsLib.OPS.paintImageXObject).length };
}, bytes);
// screen position of a point on the first page, scrolled into view
const at = (page, x, y) => page.evaluate(([x, y]) => {
  const el = document.querySelector('.page'), k = __S.scale;
  scrollTo(0, el.getBoundingClientRect().top + scrollY + y * k - innerHeight * 0.6);
  const b = el.getBoundingClientRect(); return [b.left + x * k, b.top + y * k];
}, [x, y]);

module.exports = {
  page: '/web-utilities/pdf-fill-sign.html',
  checks: [{
    name: 'the ticked box of three that share a name is the one saved, and a drop-down saves its code but shows its label',
    async run({ page, expect }) {
      await open(page, form());
      const boxes = page.locator('[data-field=status]');
      await boxes.nth(1).check();
      expect(await boxes.evaluateAll(a => a.map(b => b.checked))).toEqual([false, true, false]);
      await page.locator('[data-field=country]').selectOption({ label: 'Greece' });
      await page.locator('[data-field=name]').fill('Åse Ødegård');
      const f = await save(page), r = await read(page, f.bytes);
      expect(f.name).toBe('form-filled.pdf');
      expect(r.vals).toMatchObject({ status: 'Married', country: 'GR', name: 'Åse Ødegård' });
      expect(Buffer.from(f.bytes).length).toBeGreaterThan(1000);
      await page.check('#flatten');
      const flat = await read(page, (await save(page)).bytes);
      expect(flat.images).toBe(0);
    },
  }, {
    name: 'stamped text lands where it was clicked, and text Helvetica lacks is drawn instead of turned into ???',
    async run({ page, expect, sleep }) {
      await open(page, form(), 'Invoice #42.pdf');
      for (const [y, t] of [[600, 'Hello'], [650, 'Łódź Καλημέρα']]) {
        await page.click('[data-tool=text]');
        await page.mouse.click(...await at(page, 320, y)); await sleep(100);
        await page.keyboard.type(t); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
      }
      const f = await save(page), r = await read(page, f.bytes);
      expect(f.name).toBe('Invoice #42-filled.pdf');
      const hello = r.text.find(i => i.s === 'Hello');
      expect(Math.abs(hello.x - 320)).toBeLessThan(3);
      expect(Math.abs(792 - hello.y - 600)).toBeLessThan(8);
      expect(r.text.some(i => i.s.includes('?'))).toBe(false);
      expect(r.images).toBe(1);
    },
  }, {
    name: 'one name in Polish letters does not blank the other fields',
    async run({ page, expect }) {
      await open(page, form());
      await page.locator('[data-field=name]').fill('Łukasz');
      await page.locator('[data-field=city]').fill('Bergen');
      const f = await save(page), r = await read(page, f.bytes);
      expect(r.vals).toMatchObject({ name: 'Łukasz', city: 'Bergen' });
      const drawn = await page.evaluate(async b => {
        const doc = await PDFLib.PDFDocument.load(new Uint8Array(b));
        return doc.getForm().getField('city').acroField.getWidgets().map(w => !!w.getAppearances()?.normal);
      }, f.bytes);
      expect(drawn).toEqual([true]);
    },
  }, {
    name: 'a file that cannot be opened leaves the open document and its download alone',
    async run({ page, expect, sleep }) {
      await open(page, form());
      await page.locator('[data-field=city]').fill('Bergen');
      await page.setInputFiles('#file', { name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 nonsense') });
      await expect(page.locator('#toast')).toContainText('Could not open that PDF');
      const f = await save(page);
      expect(f.name).toBe('form-filled.pdf');
      expect((await read(page, f.bytes)).vals.city).toBe('Bergen');
    },
  }],
};
