const { crc32 } = require('zlib');
// A one-file zip without compression
const zip = (name, text) => {
  const n = Buffer.from(name), d = Buffer.from(text), h = Buffer.alloc(30), c = Buffer.alloc(46), e = Buffer.alloc(22), crc = crc32(d);
  h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(crc, 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc, 16); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 8); e.writeUInt16LE(1, 10); e.writeUInt32LE(46 + n.length, 12); e.writeUInt32LE(30 + n.length + d.length, 16);
  return Buffer.concat([h, n, d, c, n, e]);
};
const HEAD = 'created_at,actor_info,event,event_info,entity_info,ip_address,device_id,user_agent,client_platform';
const cell = s => '"' + String(s).replace(/"/g, '""') + '"';
// Fields are Python dicts, as in the real export: a name with an apostrophe is in double quotes
const row = ([at, name, event, ip, info = '']) => [at, `{'type': 'user_actor', 'uuid': 'u-${name.replace(/\W/g, '')}', 'name': ${name.includes("'") ? `"${name}"` : `'${name}'`}, 'metadata': {'email_address': None, 'sso': True}}`, event, info, '', ip, 'd1', 'Mozilla/5.0', 'web'].map(cell).join(',');
const upload = (page, rows) => page.setInputFiles('input[type=file]', { name: 'logs.zip', mimeType: 'application/zip', buffer: zip('audit_logs.csv', [HEAD, ...rows.map(row)].join('\n')) });
const emulate = async (ctx, page, zone, locale) => { const s = await ctx.newCDPSession(page); await s.send('Emulation.setTimezoneOverride', { timezoneId: zone }); if (locale) await s.send('Emulation.setLocaleOverride', { locale }); };
const card = (page, title) => page.locator('p', { hasText: new RegExp('^' + title + '$') }).first().locator('xpath=following-sibling::p[1]');

module.exports = {
  page: '/ai-tools/claude-enterprise-log-viewer.html',
  checks: [{
    name: 'names, details, search and counts match the CSV in the zip',
    async run({ page, expect }) {
      await upload(page, [
        ['2026-03-10T15:00:00Z', "Siobhán O'Brien", 'conversation_created', '10.0.0.1', `{'name': "None of Bjørn's \\"True\\" notes"}`.replace(/\\"/g, "'")],
        ['2026-03-11T15:00:00Z', 'Åse Ødegård', 'org_user_invite_sent', '10.0.0.2'],
        ['2026-03-12T15:00:00Z', "Siobhán O'Brien", 'conversation_created', '10.0.0.3'],
      ]);
      await expect(page.locator('tbody tr')).toHaveCount(3);
      await expect(card(page, 'Total Events')).toHaveText('3');
      await expect(card(page, 'Active Users')).toHaveText('2');
      await expect(card(page, 'Admin Actions')).toHaveText('1');
      await expect(card(page, 'Security Alerts')).toHaveText('1');
      await page.fill('input[type=text]', "o'brien");
      await expect(page.locator('tbody tr')).toHaveCount(2);
      await expect(page.locator('tbody tr td:nth-child(3)').first()).toHaveText("Siobhán O'Brien");
      await page.locator('tbody tr').nth(1).click();
      await expect(page.getByText("None of Bjørn's 'True' notes")).toBeVisible();
    },
  }, {
    name: 'From and To keep whole days for a visitor in New York',
    before: ({ ctx, page }) => emulate(ctx, page, 'America/New_York'),
    async run({ page, expect }) {
      await upload(page, ['09', '10', '11', '12', '13'].map(d => [`2026-03-${d}T16:00:00Z`, 'Ada', 'conversation_created', '10.0.0.1']));
      await page.fill('input[type=date] >> nth=0', '2026-03-10');
      await page.fill('input[type=date] >> nth=1', '2026-03-12');
      await expect(page.locator('tbody tr')).toHaveCount(3);
      await expect(page.locator('tbody tr td:first-child')).toContainText(['3/12/2026', '3/11/2026', '3/10/2026']);
    },
  }, {
    name: 'the daily chart works with Norwegian dates, and alerts count more than five users',
    before: ({ ctx, page }) => emulate(ctx, page, 'Europe/Oslo', 'nb-NO'),
    async run({ page, expect }) {
      await upload(page, Array.from({ length: 14 }, (_, i) => [`2026-0${1 + i % 2}-${20 + i % 2}T12:00:00Z`, 'User ' + i % 7, 'conversation_created', '10.0.0.' + i]));
      await expect(page.locator('svg text.fill-gray-600')).toHaveText(['1/20', '2/21']);
      await expect(card(page, 'Security Alerts')).toHaveText('7');
      await expect(page.locator('.border-purple-500 p', { hasText: 'Peak Day' }).locator('xpath=following-sibling::p')).toHaveText('0');
    },
  }],
};
