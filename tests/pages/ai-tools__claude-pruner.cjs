const T = s => `2026-03-10T10:00:${s}Z`;
const chat = {
  name: 'Fjord <notes>', chat_messages: [
    { uuid: 'm1', sender: 'human', created_at: T('00'), content: [{ type: 'text', text: 'Why does <img src=x onerror="window.__xss=1"> run? Blåbær 🫐' }] },
    { uuid: 'm2', sender: 'assistant', created_at: T('30'), content: [
      { type: 'thinking', thinking: 'if (a < b && c) <b>bold</b>', start_timestamp: T('10'), summaries: [{ summary: 'Compares <a> and <b>' }] },
      { type: 'tool_use', id: 't1', name: 'bash_tool', input: { command: 'echo "<p>" && ls' }, start_timestamp: T('20') },
      { type: 'tool_result', tool_use_id: 't1', name: 'bash_tool', content: [{ type: 'text', text: '<p>\na & b' }] },
      { type: 'text', text: 'Use `<div>`. [Click](javascript:window.__xss=2) or [this](https://a.example/"onmouseover="window.__xss=3)' }] },
    { uuid: 'm3', sender: 'human', created_at: T('40'), text: 'An old message without content' },
  ],
};
const wanted = [
  '<Human>Why does <img src=x onerror="window.__xss=1"> run? Blåbær 🫐</Human>',
  '<Thinking>if (a < b && c) <b>bold</b></Thinking>',
  '<ToolUse name="bash_tool">{\n  "command": "echo \\"<p>\\" && ls"\n}</ToolUse>\n<ToolResult name="bash_tool"><p>\na & b</ToolResult>',
  '<Assistant>Use `<div>`. [Click](javascript:window.__xss=2) or [this](https://a.example/"onmouseover="window.__xss=3)</Assistant>',
  '<Human>An old message without content</Human>',
].join('\n\n');
const send = page => page.evaluate(data => window.postMessage({ type: 'claude-conversation', data }, '*'), chat);

module.exports = {
  page: '/ai-tools/claude-pruner.html',
  checks: [{
    name: 'the demo loads, and deselecting tools leaves them out of the copy',
    async run({ page, expect }) {
      await page.click('text=Try the Demo');
      await expect(page.locator('.stats')).toContainText('Messages: 2/2');
      await page.click('#toggle-tools');
      await expect(page.locator('.stats')).toContainText('Tools: 0/');
      await page.click('#copy-selected');
      const text = await page.evaluate(() => navigator.clipboard.readText());
      expect(text).toContain('<Assistant>');
      expect(text).not.toContain('<ToolUse');
    },
  }, {
    name: 'a conversation about HTML exports exactly as written and runs nothing',
    async run({ page, ctx, expect, sleep }) {
      await send(page);
      await expect(page.locator('.stats')).toContainText('Messages: 3/3');
      await page.click('#copy-selected');
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(wanted);
      const [tab] = await Promise.all([ctx.waitForEvent('page'), page.click('#render-html')]);
      await expect(tab.locator('.msg.human').first()).toContainText('<img src=x');
      expect(await tab.locator('a[href^="javascript:"], [onmouseover], .conversation img').count()).toBe(0);
      await sleep(300);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
      await page.click('#toggle-all');
      await expect(page.locator('.stats')).toContainText('Words: 0 | Tokens: ~0');
    },
  }, {
    name: 'a page on a look-alike address cannot send a conversation',
    before: ({ mock }) => mock('https://austegard.com.evil.example/**', { contentType: 'text/html', body: '<iframe src="https://austegard.com/ai-tools/claude-pruner.html" width=900 height=600></iframe>' }),
    async run({ page, expect, sleep }) {
      await page.goto('https://austegard.com.evil.example/');
      const frame = page.frameLocator('iframe');
      await expect(frame.locator('h1')).toHaveText('Claude Pruner');
      await page.evaluate(data => frames[0].postMessage({ type: 'claude-conversation', data }, '*'), chat);
      await sleep(500);
      await expect(frame.locator('.landing')).toBeVisible();
    },
  }, {
    name: 'on a phone the page has the width of the screen and the controls scroll away',
    phone: true,
    async run({ page, expect }) {
      await page.click('text=Try the Demo');
      await expect(page.locator('.stats')).toContainText('Messages: 2/2');
      expect(await page.evaluate(() => innerWidth)).toBeLessThan(500);
      const thinking = await page.locator('#toggle-thinking').boundingBox();
      expect(thinking.x + thinking.width).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
      await page.evaluate(() => scrollTo(0, 900));
      await expect(page.locator('.controls')).not.toBeInViewport();
    },
  }],
};
