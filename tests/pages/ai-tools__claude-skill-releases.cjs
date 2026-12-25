const rel = (id, skill, v, day, body) => ({ id, name: `${skill} v${v}`, tag_name: `${skill}-v${v}`, published_at: `2026-0${day}T12:00:00Z`, body, html_url: `https://github.com/oaustegard/claude-skills/releases/tag/${skill}-v${v}`,
  assets: [{ id: id * 10, name: `${skill}.zip`, browser_download_url: `https://github.com/oaustegard/claude-skills/releases/download/${skill}-v${v}/${skill}.zip` }, { id: id * 10 + 1, name: 'notes.txt', browser_download_url: 'x' }] });
const all = [
  rel(1, 'mapping', '1.0.0', '1-10', '# mapping\n\nFirst **release**\n\n---\nhidden'),
  rel(2, 'boxing', '2.1.0', '2-10', '<!-- generated -->\n\nFix <img src=x onerror="window.__xss=1"> and [this](javascript:window.__xss=2) or [docs](https://example.com/)'),
  rel(3, 'mapping', '1.1.0', '3-10', 'Second ![diagram](assets/example.png)'),
];
const before = ({ mock }) => mock('https://api.github.com/**', req => ({ json: new URL(req.url()).searchParams.get('page') === '1' ? all : [] }));
const HOME = 'https://austegard.com/ai-tools/claude-skill-releases.html';

module.exports = {
  page: '/ai-tools/claude-skill-releases.html',
  checks: [{
    name: 'releases are grouped by skill, newest first, with their zip files',
    before,
    async run({ page, expect }) {
      await expect(page.locator('[data-skill-section] > h2')).toHaveText([/boxing\s*\(1 versions\)/, /mapping\s*\(2 versions\)/]);
      await expect(page.locator('[data-release-section] h2')).toHaveText([/boxing v2.1.0/, /mapping v1.1.0/, /mapping v1.0.0/]);
      await expect(page.locator('a[download]')).toHaveCount(3);
      await expect(page.getByText('Total skills: 2 (Total releases: 3)')).toBeVisible();
      await page.click('button:has-text("Latest")');
      await expect(page.locator('[data-skill-section] > h2').first()).toHaveText(/mapping/);
      await page.goBack();
      await expect(page.locator('[data-skill-section] > h2').first()).toHaveText(/boxing/);
      await page.goForward();
      await expect(page.locator('[data-skill-section] > h2').first()).toHaveText(/mapping/);
    },
  }, {
    name: 'Back leaves the page on the first press',
    before,
    async run({ page, expect }) {
      await page.goto('https://austegard.com/ai-tools/index.html'); await page.goto(HOME);
      await expect(page.locator('[data-release-section]')).toHaveCount(3);
      await page.goBack();
      await expect(page).toHaveURL('https://austegard.com/ai-tools/index.html');
    },
  }, {
    name: 'HTML and script links in release notes stay text',
    before,
    async run({ page, expect, sleep }) {
      const notes = page.locator('.prose').first();
      await expect(notes).toHaveText('Fix <img src=x onerror="window.__xss=1"> and this or docs');
      await expect(notes.locator('a')).toHaveCount(1);
      await sleep(300);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }, {
    name: 'an image path from the skill repo shows as its description, not as a broken image',
    before,
    async run({ page, expect }) {
      await expect(page.locator('.prose', { hasText: 'Second diagram' })).toBeVisible();
      await expect(page.locator('.prose img')).toHaveCount(0);
    },
  }],
};
