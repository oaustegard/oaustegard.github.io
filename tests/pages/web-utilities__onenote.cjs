// The page forwards to onenote: at once, which leaves the load event pending: go on as soon as the page is there
const visit = async (page, query) => {
  await page.goto('https://austegard.com/web-utilities/onenote.html?' + query, { waitUntil: 'commit' }).catch(() => {});
  await page.waitForFunction(() => document.getElementById('oneNoteLink')?.getAttribute('href').startsWith('onenote:'), null, { timeout: 8000 });
  return page.evaluate(() => document.getElementById('oneNoteLink').getAttribute('href'));
};
const LINK = 'onenote:https://example.com/Notes/C%23%20tips.one#Q%26A%20100%25&section-id={407570BB-A4B0-42C5-B78A-CC4A40BF3F29}&end';
module.exports = {
  page: '/web-utilities/onenote.html',
  checks: [{
    name: 'the link made by the form leads back to the same OneNote link',
    async run({ page, expect }) {
      await page.fill('#oneNoteUrl', LINK);
      await page.click('#oneNoteForm button');
      const forwarder = await page.getAttribute('#forwarderLink', 'href');
      expect(await visit(page, forwarder.split('?')[1])).toBe(LINK);
    },
  }, {
    name: 'a link appended by hand keeps the # of a section named C#',
    async run({ page, expect }) { expect(await visit(page, LINK.slice('onenote:'.length))).toBe(LINK); },
  }, {
    name: 'HTML in the address is shown as text, not run',
    async run({ page, expect, sleep }) {
      await visit(page, encodeURIComponent('x"><img src=x onerror="window.__xss=1">'));
      await sleep(300);
      expect(await page.evaluate(() => [window.__xss ?? null, document.querySelectorAll('pre img').length])).toEqual([null, 0]);
    },
  }],
};
