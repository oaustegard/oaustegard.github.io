const fs = require('fs');
// Load a CSV through the file button and read the saved workbook back: { A1: [value, format, formula], ... }
async function convert(page, name, mimeType, bytes) {
  const download = page.waitForEvent('download', { timeout: 10000 });
  await page.setInputFiles('#csvFileInput', { name, mimeType, buffer: Buffer.from(bytes) });
  const file = await download;
  const base64 = fs.readFileSync(await file.path()).toString('base64');
  const cells = await page.evaluate(data => {
    const sheet = Object.values(XLSX.read(data, { type: 'base64', cellNF: true }).Sheets)[0];
    return Object.fromEntries(Object.entries(sheet).filter(([k]) => k[0] !== '!').map(([k, c]) => [k, [c.v, c.z, c.f]]));
  }, base64);
  return { name: file.suggestedFilename(), cells };
}
module.exports = {
  page: '/web-utilities/csv-to-xslx.html',
  checks: [{
    name: 'postcodes, card numbers, ranges, dates and formulas arrive in Excel as written',
    async run({ page, expect }) {
      const { name, cells } = await convert(page, 'orders.csv', 'text/csv',
        'name,zip,card,range,date,sum,qty\r\n"Smith, John\nJr",02139,4111111111111111,10-12,2024-01-15,=1+1,1234.5\r\n');
      expect(name).toBe('orders.xlsx');
      expect(cells.A2[0]).toBe('Smith, John\nJr');
      expect(cells.B2[0]).toBe('02139');
      expect(cells.C2[0]).toBe('4111111111111111');
      expect(cells.D2[0]).toBe('10-12');
      expect(cells.E2.slice(0, 2)).toEqual([45306, 'yyyy-mm-dd']);
      expect(cells.F2[0]).toBe('=1+1');
      expect(cells.F2[2]).toBeUndefined();
      expect(cells.G2[0]).toBe(1234.5);
    },
  }, {
    name: 'a semicolon file with decimal commas keeps its numbers',
    async run({ page, expect }) {
      const { cells } = await convert(page, 'priser.csv', 'text/csv', '\ufeffvare;pris;vekt\r\nBrød;29,90;1,5\r\nSmør;1.234,56;0,75\r\n');
      expect([cells.A2[0], cells.B2[0], cells.C2[0], cells.B3[0], cells.C3[0]]).toEqual(['Brød', 29.9, 1.5, 1234.56, 0.75]);
    },
  }, {
    name: 'a Latin-1 file opens, also when Windows calls it an Excel file',
    async run({ page, expect }) {
      const { cells } = await convert(page, 'navn.csv', 'application/vnd.ms-excel', Buffer.from('navn,by\r\nBjørn,Ålesund\r\n', 'latin1'));
      expect([cells.A2[0], cells.B2[0]]).toEqual(['Bjørn', 'Ålesund']);
    },
  }],
};
