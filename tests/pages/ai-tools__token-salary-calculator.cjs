const card = (page, title) => page.locator('div', { hasText: title }).last().locator('xpath=..');

module.exports = {
  page: '/ai-tools/token-salary-calculator.html',
  checks: [{
    name: '200 tasks a day at $350K gives the recomputed team sizes and budgets',
    async run({ page, expect }) {
      // Blended rate: 93% of $1.90 + 7% of $25 = $3.517/1M; 350K tokens = $1.231 a task. An engineer does 4h / 1.5h = 2.7 tasks and reviews 4h / 8min = 30.
      await expect(page.getByText('$1.231/task at $3.517/1M blended')).toBeVisible();
      await expect(card(page, /^Baseline · Humans only/)).toContainText(/38\s*engineers\s*\$13\.3M/);   // 200 * 1.5h / 8h = 37.5
      await expect(card(page, /^Pure tokens · No humans/)).toContainText(/0\s*engineers\s*\$64K/);       // 200 * 260 days * $1.231
      await expect(card(page, /^Huang · Keep all/)).toContainText(/7\s*engineers\s*\$3\.7M/);            // 200 / 32.7 = 6.1; 7 * $525K
      await expect(card(page, /^Yegge · Cut 50%/)).toContainText(/7\s*engineers\s*\$4\.9M/);             // 7 * $700K
      await expect(page.locator('tbody tr')).toHaveCount(7);
    },
  }, {
    name: 'a shared link restores the settings, and a team of exactly 3 is not rounded up to 4',
    url: '/ai-tools/token-salary-calculator.html?t=20&l=4&k=350000&h=6.5&p=3&o=7&m=20&w=-1&c=200000',
    async run({ page, expect }) {
      await expect(page.locator('h1')).toHaveText('What does it cost to ship 20 tasks/day?');
      await expect(card(page, /^Minimum viable team$/)).toContainText(/3\s*engineers\s*\$450K\s*salary/);  // 6.5h / 3h + 1.5h / 20min = 6 2/3 a day
      await page.click('text=Copy link');
      expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('?t=20&l=4&k=350000&h=6.5&p=3&o=7&m=20&w=-1');
    },
  }, {
    name: 'a mangled link and an emptied salary box do not break the page',
    url: '/ai-tools/token-salary-calculator.html?l=99&t=abc',
    async run({ page, expect }) {
      await expect(page.locator('h1')).toHaveText('What does it cost to ship 200 tasks/day?');
      await page.click('button:has-text("Custom")');
      await page.fill('input[type=number]', '');
      await expect(page.locator('body')).not.toContainText(/NaN|Infinity|undefined/);
    },
  }],
};
