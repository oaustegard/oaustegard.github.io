// Each check sets a time zone: the page once read birthdates in UTC and did the arithmetic in local time.
// Today is always 25 December 2026 here.
const zone = id => async ({ page, ctx }) => {
  await page.clock.setFixedTime(new Date('2026-12-25T15:00:00Z'));
  const c = await ctx.newCDPSession(page); await c.send('Emulation.setTimezoneOverride', { timezoneId: id });
};
const future = page => page.locator('#future-values p').allTextContents();
const local = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { timeZone: 'UTC' });
module.exports = {
  page: '/fun-and-games/IAmNTimesAsOldAsYou.html',
  checks: [{
    // 2005-01-01 is 9132 days after 1980-01-01, so the older one is twice as old 18264 days after 1980-01-01, on 2030-01-02
    name: 'the day one person is exactly twice as old is right in New York', before: zone('America/New_York'),
    async run({ page, expect }) {
      await page.fill('#older', '1980-01-01'); await page.fill('#younger', '2005-01-01'); await page.selectOption('#precision', 'd');
      await page.click('button');
      expect(await future(page)).toEqual([`Will be exactly 2x on: ${local(2030, 1, 2)}`]);
    },
  }, {
    name: 'the same link gives the same day in Oslo', before: zone('Europe/Oslo'), url: '/fun-and-games/IAmNTimesAsOldAsYou.html?o=1980-01-01&y=2005-01-01&p=d',
    async run({ page, expect }) { expect(await future(page)).toEqual([`Will be exactly 2x on: ${local(2030, 1, 2)}`]); },
  }, {
    name: 'someone born on 1 January 2000 is as many years old as the calendar says', before: zone('America/New_York'), url: '/fun-and-games/IAmNTimesAsOldAsYou.html?o=1990-01-01&y=2000-01-01&p=y',
    async run({ page, expect }) {
      await expect(page.locator('#current-ages')).toContainText("Older person's age: 36.0 years");
      await expect(page.locator('#current-ages')).toContainText("Younger person's age: 26.0 years");
    },
  }, {
    name: 'a leap-day birthday works', before: zone('America/New_York'), url: '/fun-and-games/IAmNTimesAsOldAsYou.html?o=1984-02-29&y=2012-02-29&p=d',
    async run({ page, expect }) { expect((await future(page))[0]).toBe(`Will be exactly 2x on: ${local(2040, 2, 29)}`); },   // 10227 days apart
  }, {
    name: 'a baby born this year gets a list of dates, not a garbage ratio', before: zone('America/New_York'),
    async run({ page, expect }) {
      await page.fill('#older', '1996-05-17'); await page.fill('#younger', '2026-11-03'); await page.click('button');
      await expect(page.locator('#multiplier')).toContainText('none yet');
      await expect(page.locator('#current-ages')).toContainText("Younger person's age: 0.0 years");
      const list = await future(page); expect(list.length).toBe(30);                    // 2x to 31x, as it will read next year
      expect(list[0]).toContain('2x on: 5/1'); expect(list[0]).toContain('/2056');      // 30 years apart, so at 60
    },
  }, {
    name: 'an empty birthdate shows no NaN', before: zone('America/New_York'),
    async run({ page, expect }) {
      await page.fill('#older', '1980-01-01'); await page.click('button');
      await expect(page.locator('#result')).toBeHidden(); expect(await page.locator('body').innerText()).not.toContain('NaN');
    },
  }, {
    name: 'Back leaves the page after a calculation instead of doing nothing',
    async run({ page, expect }) {
      const before = await page.evaluate(() => history.length);
      await page.fill('#older', '1980-01-01'); await page.fill('#younger', '2005-01-01'); await page.click('button');
      expect(page.url()).toContain('o=1980-01-01'); expect(await page.evaluate(() => history.length)).toBe(before);
    },
  }],
};
