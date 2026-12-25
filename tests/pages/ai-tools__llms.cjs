const DATA = {
  sample_spec: {},
  'b-model': { litellm_provider: 'other"><img src=x onerror="window.__xss=1">', mode: 'chat', max_input_tokens: 8000, max_output_tokens: 1000, input_cost_per_token: 1e-6, output_cost_per_token: 2e-6 },
  'a-model<img src=x onerror="window.__xss=2">': { litellm_provider: 'openai', mode: 'chat', max_input_tokens: 4096, input_cost_per_token: 3.75e-8, output_cost_per_token: 1e-5, supports_vision: true },
  'c-model': { litellm_provider: 'openai', mode: 'embedding' },
  'd-model': { litellm_provider: 'openai', mode: 'chat', max_input_tokens: 200000, max_output_tokens: 64000, input_cost_per_token: 6e-6, output_cost_per_token: 3e-5 },
};
const URL = 'https://raw.githubusercontent.com/BerriAI/litellm/**';
const before = ({ mock }) => mock(URL, { json: DATA });
const ids = (page) => page.$$eval('#modelTable tr td:first-child', (a) => a.map((x) => x.textContent.trim()[0]).join(''));

module.exports = {
  page: '/ai-tools/llms.html',
  checks: [{
    name: 'prices read per million tokens, and search and filters narrow the table',
    before,
    async run({ page, expect }) {
      await expect(page.locator('#modelTable tr')).toHaveCount(4);
      const row = (t) => page.locator('#modelTable tr', { hasText: t });
      await expect(row('d-model')).toContainText('$6.00');
      await expect(row('d-model')).toContainText('$30.00');
      await expect(row('a-model')).toContainText('$0.0375');      // not rounded to $0.04
      await page.fill('#search', 'b-model | embedding');
      expect(await ids(page)).toBe('bc');
      await page.click('#clearFilters');
      await page.selectOption('[data-column="input_cost_per_token"]', '<0.000001');
      expect(await ids(page)).toBe('a');                           // c has no price, so it is not "under $1"
      await page.click('#clearFilters');
      await page.click('th[data-sort="input_cost_per_token"] > div:first-child');
      expect(await ids(page)).toBe('abdc');                        // cheapest first, N/A last
    },
  }, {
    name: 'using a column filter does not re-sort the table',
    before,
    async run({ page, expect }) {
      await expect(page.locator('#modelTable tr')).toHaveCount(4);
      expect(await ids(page)).toBe('abcd');
      await page.click('input[data-column="id"]');
      expect(await ids(page)).toBe('abcd');
    },
  }, {
    name: 'Clear Filters also clears every filter from the shareable address',
    before,
    async run({ page, expect }) {
      await page.selectOption('[data-column="mode"]', 'chat');
      await page.selectOption('[data-column="litellm_provider"]', 'openai');
      expect(page.url()).toContain('filter_mode=chat&filter_litellm_provider=openai');
      await page.click('#clearFilters');
      expect(page.url()).not.toContain('filter_');
    },
  }, {
    name: 'markup in the price data is shown as text, never run',
    before,
    async run({ page, expect, sleep }) {
      await expect(page.locator('#modelTable tr')).toHaveCount(4);
      await sleep(300);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
      await expect(page.locator('#modelTable')).toContainText('a-model<img');
    },
  }, {
    name: 'the live LiteLLM price file still loads',
    live: true, phone: true,
    async run({ page, expect }) {
      await expect(page.locator('#modelCount')).toContainText(/Showing \d{4,} of/, { timeout: 25000 });
    },
  }],
};
