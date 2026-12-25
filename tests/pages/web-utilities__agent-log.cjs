const fs = require('fs');
module.exports = {
  page: '/web-utilities/agent-log.html',
  checks: [{
    name: 'the downloaded log has the console calls, the error and the failed request, but no password',
    async run({ page, expect }) {
      for (const id of ['tStart', 'tTick', 'tThrow', 'tFetch', 'tWatch']) await page.locator('#' + id).evaluate(button => button.click());
      await page.fill('#demoPass', 'hunter2secret');
      await page.fill('#demoText', 'blåbær');
      await page.locator('#demoText').blur();
      await expect(page.locator('#feed')).toContainText('no-such-file.json', { timeout: 8000 });
      await expect(page.locator('#feed')).toContainText('blåbær', { timeout: 8000 });
      const download = page.waitForEvent('download');
      await page.locator('#dl').evaluate(button => button.click());
      const text = fs.readFileSync(await (await download).path(), 'utf8');
      const names = JSON.parse(text).resourceLogs.flatMap(r => r.scopeLogs[0].logRecords).map(r => r.eventName);
      for (const name of ['agentlog.start', 'console.log', 'error.uncaught', 'http.fetch', 'dom.input']) expect(names).toContain(name);
      expect(text).toContain('blåbær');
      expect(text).not.toContain('hunter2');
    },
  }, {
    name: 'the bookmarklet turns logging on on another page',
    async run({ page, expect }) {
      const bookmarklet = await page.getAttribute('#bm', 'href');
      await page.goto('https://austegard.com/biking/calories-to-watts.html');
      await page.evaluate(url => { location.href = url; }, bookmarklet);
      await expect.poll(() => page.evaluate(() => window.AgentLog?.on ?? null)).toBe(true);
    },
  }],
};
