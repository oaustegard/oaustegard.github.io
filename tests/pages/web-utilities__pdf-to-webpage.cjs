const obj = (body, trailer = '') => {
  let out = '%PDF-1.5\n'; const at = [];
  body.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  return Buffer.from(out + `xref\n0 ${body.length + 1}\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${body.length + 1}/Root 1 0 R${trailer}>>\nstartxref\n${x}\n%%EOF`, 'latin1');
};
const page1 = (attrs, content, extra = []) => obj([
  '<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
  `<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]${attrs}/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>/XObject<</Im 6 0 R>>>>>>`,
  `<</Length ${content.length}>>stream\n${content}\nendstream`,
  '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>', ...extra]);
// 2x4 pixels: the top row red, the other three blue
const IMAGE = '<</Type/XObject/Subtype/Image/Width 2/Height 4/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/ASCIIHexDecode/Length 49>>stream\n' + 'ff0000'.repeat(2) + '0000ff'.repeat(6) + '>\nendstream';
// one page reading "Secret page", password hunter2
const LOCKED = Buffer.from('JVBERi0xLjcKJcK1wrYKJSBXcml0dGVuIGJ5IE11UERGIDEuMjguNwoKMSAwIG9iago8PC9UeXBlL0NhdGFsb2cvUGFnZXMgMiAwIFIvSW5mbzw8L1Byb2R1Y2VyPEY1N0QxNzM2Q0I1QzBGQjc1QTkwREI0NDFCMDM1RDBFQjBDOTUyOTc2NEI0QkE5QTczNzkwQjhBQzREQ0Q1Qzg+Pj4+PgplbmRvYmoKCjIgMCBvYmoKPDwvVHlwZS9QYWdlcy9Db3VudCAxL0tpZHNbNCAwIFJdPj4KZW5kb2JqCgozIDAgb2JqCjw8L0ZvbnQ8PC9oZWx2IDUgMCBSPj4+PgplbmRvYmoKCjQgMCBvYmoKPDwvVHlwZS9QYWdlL01lZGlhQm94WzAgMCA1OTUgODQyXS9Sb3RhdGUgMC9SZXNvdXJjZXMgMyAwIFIvUGFyZW50IDIgMCBSL0NvbnRlbnRzWzYgMCBSXT4+CmVuZG9iagoKNSAwIG9iago8PC9UeXBlL0ZvbnQvU3VidHlwZS9UeXBlMS9CYXNlRm9udC9IZWx2ZXRpY2EvRW5jb2RpbmcvV2luQW5zaUVuY29kaW5nPj4KZW5kb2JqCgo2IDAgb2JqCjw8L0xlbmd0aCA5Nj4+CnN0cmVhbQrHfwFu6UpGboSrMIHlAiZXZ2tpZl9SNICvs6Ps8IWDyA437/N8targH+kcJWjFONmhWGBhUgOtVTT9ni5zARg+H7GXwgQORcgJZ5VSPQVp5jl+8Jzbzigydk4PVpTwjVEKZW5kc3RyZWFtCmVuZG9iagoKeHJlZgowIDcKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDQyIDAwMDAwIG4gCjAwMDAwMDAxNzIgMDAwMDAgbiAKMDAwMDAwMDIyNCAwMDAwMCBuIAowMDAwMDAwMjY1IDAwMDAwIG4gCjAwMDAwMDAzNzIgMDAwMDAgbiAKMDAwMDAwMDQ2MSAwMDAwMCBuIAoKdHJhaWxlcgo8PC9TaXplIDcvUm9vdCAxIDAgUi9JRFs8QzM4OUMzOURDMjlDNjczRTYyNjMwNTM0QzNCNEMyOTg+PEQ1OTUyMUIwMzkxMzAwQjExNjhCNkNEMjBCRkY4RTI1Pl0vRW5jcnlwdDw8L0ZpbHRlci9TdGFuZGFyZC9SIDYvViA1L0xlbmd0aCAyNTYvUCAtMzkwNC9FbmNyeXB0TWV0YWRhdGEgdHJ1ZS9TdG1GL1N0ZENGL1N0ckYvU3RkQ0YvQ0Y8PC9TdGRDRjw8L0F1dGhFdmVudC9Eb2NPcGVuL0NGTS9BRVNWMy9MZW5ndGggMzI+Pj4+L088QzU1NjcwMTJGMDU1NUI4NTRERjk3NzM1NzhGMjlDMDNGMzU5RURDMURFRDNCQTIyMjVERkM1RUY1QTM4NEZEODJEREZBRjgyRUU4MTkwOTlEOTQ0Nzc1OEE5NjlENzZDPi9VPEJFNTIyNTBCRDE5NjBGRDlBRkExN0VENkM5QjA2NzgzMUUzMTI2MkE4RkFDMUJEN0U4ODQwNEI5NjVEM0FDQUE1RkE2QTAwMDNFNDAxQUZGODZGQkY4NDExMDhBQzY1RT4vT0U8RjgwOEQ2RURFMTJDMzJGNDQ2OUY4NjdBMEUzNzE1OENERjY5OUNBODJDMjg0M0E0NjEyNkFDM0U0QUI5MzZDRj4vVUU8NUFDMzJGODEyRDkwRDc1QUZDQzZCOUE2QjI5NzlBQzc4RkIzMDAzRDAwNzNEN0M2RTk2Qjc2QzRCRkM5NTlCND4vUGVybXM8RUVEQkVCNkJBNjMyMzU2N0Y1MjhCMUVDRjgxQkI3Mjk+Pj4+PgpzdGFydHhyZWYKNjA2CiUlRU9GCg==', 'base64');
const convert = async (page, buffer, name = 'doc.pdf') => {
  await page.setInputFiles('#file-input', { name, mimeType: 'application/pdf', buffer });
  await page.waitForFunction(() => /^Done/.test(document.querySelector('#status').textContent) || !document.querySelector('#error').hidden, null, { timeout: 25000 });
  return page.locator('#output').innerText();
};

module.exports = {
  page: '/web-utilities/pdf-to-webpage.html',
  checks: [{
    name: 'paragraphs come out as text, HTML in the PDF stays text, and the download is named after the title',
    timeout: 60000,
    async run({ page, expect, sleep }) {
      const text = await convert(page, page1('', 'BT /F1 24 Tf 72 700 Td (Bl\xe5b\xe6r report) Tj /F1 11 Tf 0 -40 Td (This is the first line of a paragraph that goes on) Tj 0 -14 Td (and ends here with <img src=x onerror="window.__xss=1"> as text.) Tj ET', [IMAGE]));
      expect(text).toContain('Blåbær report');
      expect(text).toContain('goes on and ends here with <img src=x');
      await sleep(200);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
      await page.evaluate(() => { HTMLAnchorElement.prototype.click = function () { window.__savedAs = this.download; }; });
      await page.click('#download-btn');
      await expect.poll(() => page.evaluate(() => window.__savedAs)).toBe('Blåbær-report.html');
    },
  }, {
    name: 'a landscape page stored turned (/Rotate 90) keeps its text',
    timeout: 60000,
    async run({ page, expect }) {
      const text = await convert(page, page1('/Rotate 90', 'BT /F1 12 Tf 0 1 -1 0 100 72 Tm (First landscape line of the table) Tj 0 -30 Td (Second landscape line) Tj ET', [IMAGE]));
      expect(text).toContain('First landscape line of the table');
      expect(text.indexOf('Second landscape line')).toBeGreaterThan(text.indexOf('First landscape'));
    },
  }, {
    name: 'two columns on the same baselines read left column first, and a page shown sideways still reads',
    timeout: 60000,
    async run({ page, expect }) {
      const rows = Array.from({ length: 20 }, (_, i) => `1 0 0 1 60 ${700 - 14 * i} Tm (left row ${i + 1} has words in it to read) Tj 1 0 0 1 330 ${700 - 14 * i} Tm (right row ${i + 1} has words in it to read) Tj`).join(' ');
      for (const rotate of ['', '/Rotate 90']) {
        const text = await convert(page, page1(rotate, `BT /F1 11 Tf ${rows} ET`, [IMAGE]));
        const order = ['left row 1 ', 'left row 20 ', 'right row 1 ', 'right row 20 '].map(t => text.indexOf(t));
        expect(order.every(i => i >= 0)).toBe(true);
        expect(order).toEqual([...order].sort((a, b) => a - b));
        await page.evaluate(() => { document.querySelector('#status').textContent = ''; document.querySelector('#file-input').value = ''; });
      }
    },
  }, {
    name: 'a scan on a turned page (/Rotate 90) is shown turned and whole, as in a PDF viewer',
    timeout: 60000,
    async run({ page, expect }) {
      // the picture's top row is red; /Rotate 90 turns the page so that the red edge is on the right
      await convert(page, page1('/Rotate 90', 'q 612 0 0 792 0 0 cm /Im Do Q', [IMAGE]));
      const [w, h, left, right] = await page.evaluate(async () => {
        const i = document.querySelector('#output img'); await i.decode();
        const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight;
        const x = c.getContext('2d'); x.drawImage(i, 0, 0);
        const at = (u, v) => [...x.getImageData(Math.floor(c.width * u), Math.floor(c.height * v), 1, 1).data].slice(0, 3);
        return [c.width, c.height, at(.05, .5), at(.95, .5)];
      });
      expect(w).toBeGreaterThan(h);
      expect([left[2] > 150, right[0] > 150]).toEqual([true, true]);
    },
  }, {
    name: 'a password-protected PDF opens once the password is typed',
    timeout: 60000,
    async run({ page, expect }) {
      page.on('dialog', d => d.accept('hunter2'));
      const text = await convert(page, LOCKED, 'locked.pdf');
      expect(await page.locator('#error').isHidden()).toBe(true);
      expect(text).toContain('Secret page');
    },
  }],
};
