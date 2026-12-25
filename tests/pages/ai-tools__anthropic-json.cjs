const RAW = 'https://gist.githubusercontent.com/**';
const response = {
  id: 'msg_01', type: 'message', role: 'assistant', model: 'claude-opus-4-6', stop_reason: 'tool_use',
  content: [
    { type: 'thinking', thinking: 'Blåbær først, så <code> 🫐', signature: 'x' },
    { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'blåbærpai oppskrift' } },
    { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', url: 'https://example.com/pai', title: 'Pai & paier', page_age: '3 days' }] },
    { type: 'text', text: '# Resultat\n\nBruk **400 g** bær.\n\n- mel\n- <b>smør</b>' },
    { type: 'text', text: 'It costs money.', citations: [{ type: 'web_search_result_location', url: 'https://example.com/pai', title: 'Pai', cited_text: 'about $1.50 & "more"' }] },
    { type: 'tool_use', id: 't1', name: 'save_recipe', input: { name: 'pai' } },
  ],
};
const load = async (page, link) => { await page.fill('.gist-input', link); await page.click('.load-btn'); };

module.exports = {
  page: '/ai-tools/anthropic-json.html',
  checks: [{
    name: 'a gist.github.com link shows the thinking, search, text, citation and tool call',
    before: ({ mock }) => mock(RAW, req => req.url().includes('/someone/0123456789abcdef0123456789abcdef/raw') ? { json: response } : { status: 404 }),
    async run({ page, expect }) {
      await load(page, 'https://gist.github.com/someone/0123456789abcdef0123456789abcdef#file-r-json');
      await expect(page.locator('.content-text h1')).toHaveText('Resultat');
      await expect(page.locator('.content-text strong')).toHaveText('400 g');
      await expect(page.locator('.content-text li')).toHaveText(['mel', '<b>smør</b>']);
      await expect(page.locator('.thinking-content').first()).toHaveText('Blåbær først, så <code> 🫐');
      await expect(page.locator('.search-result a')).toHaveText('Pai & paier');
      await expect(page.locator('a.citation')).toHaveAttribute('title', 'Pai: about $1.50 & "more"');
      await expect(page.locator('.collapsible-header').last()).toContainText('save_recipe');
      await page.reload();                                   // the address bar keeps the gist
      await expect(page.locator('.content-text h1')).toHaveText('Resultat');
    },
  }, {
    name: 'a response from a link cannot run script on this site',
    url: '/ai-tools/anthropic-json.html?gist=https://evil.example/r.json',
    before: ({ mock }) => mock('https://evil.example/**', { json: { content: [
      { type: 'text', text: 'Hello <img src=x onerror="window.__xss=1">' },
      { type: 'text', text: 'Cited', citations: [{ url: 'javascript:window.__xss=2', title: '"><img src=x onerror="window.__xss=3">', cited_text: 'x' }] },
      { type: 'server_tool_use', name: 'web_search', input: { query: 'q' } },
      { type: 'web_search_tool_result', content: [{ type: 'web_search_result', url: 'javascript:window.__xss=4', title: 'Result' }] },
    ] } }),
    async run({ page, expect, sleep }) {
      await expect(page.locator('.content-text').first()).toContainText('<img src=x');
      await sleep(300);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
      expect(await page.locator('a[href^="javascript:"]').count()).toBe(0);
    },
  }, {
    name: 'a failed search and JSON that is not a response both say so',
    before: ({ mock }) => mock(RAW, req => ({ json: req.url().includes('aaaa') ? { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } } : { content: [
      { type: 'server_tool_use', name: 'web_search', input: { query: 'q' } },
      { type: 'web_search_tool_result', content: { type: 'web_search_tool_result_error', error_code: 'max_uses_exceeded' } },
      { type: 'text', text: 'I could not search.' }] } })),
    async run({ page, expect }) {
      await load(page, 'https://gist.github.com/someone/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
      await expect(page.locator('.content-text')).toHaveText('I could not search.');
      await page.click('.collapsible-header');
      await expect(page.locator('.search-section')).toContainText('max_uses_exceeded');
      await load(page, 'https://gist.github.com/someone/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
      await expect(page.locator('.error')).toContainText('Overloaded');
    },
  }],
};
