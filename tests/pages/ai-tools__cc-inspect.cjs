const fs = require('fs'), os = require('os'), path = require('path');
const download = async (page) => {
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('text=Download cc-inspect.py')]);
  return d.path();
};
// Claude Code logs one line per content block, and each line repeats its message's id and usage
const line = (type, s, message) => JSON.stringify({ type, sessionId: 'a1', timestamp: `2026-03-10T14:00:${s}.000Z`, cwd: '/home/me/app', message: { role: type, ...message } });
const said = (s, id, block) => line('assistant', s, { id, model: 'claude-opus-4-6', content: [block], usage: { input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 1000, cache_creation_input_tokens: 500 } });
const log = [
  line('user', '00', { content: 'Fix the blåbær parser' }),
  said('02', 'msg_1', { type: 'text', text: 'Looking.' }),
  said('03', 'msg_1', { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/home/me/app/a.py' } }),
  line('user', '04', { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'print(1)' }] }),
  said('20', 'msg_2', { type: 'text', text: 'Done.' }),
  line('user', '40', { content: [{ type: 'text', text: '[Request interrupted by user]' }] }),
  line('user', '50', { content: '<command-name>/clear</command-name>' }),
].join('\n') + '\n{"type":"assistant","mess';                                     // the last line is cut off

module.exports = {
  page: '/ai-tools/cc-inspect.html',
  checks: [{
    name: 'the download is the script, with every section and flag the page describes',
    async run({ page, expect }) {
      const py = fs.readFileSync(await download(page), 'utf8');
      expect(py).toMatch(/^#!.*python3/);
      const sections = await page.locator('table tbody td:first-child code').allTextContents();
      expect(sections.length).toBe(12);
      for (const s of sections) expect(py).toContain(`"${s}"`);
      const flags = [...new Set((await page.locator('body').innerText()).match(/--[a-z-]+/g))];
      for (const f of flags) expect(py).toContain(`"${f}"`);
    },
  }, {
    name: 'the script counts each message, command and interruption once',
    async run({ page, expect }) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-inspect-'));
      try {
        fs.mkdirSync(`${dir}/projects/-home-me-app`, { recursive: true });
        fs.writeFileSync(`${dir}/projects/-home-me-app/a1.jsonl`, log);
        // read through the page: a browser download comes from the live site, not from the files under test
        fs.writeFileSync(`${dir}/cc-inspect.py`, await page.evaluate(() => fetch('cc-inspect.py').then(r => r.text())));
        const out = require('child_process').execFileSync('python3', [`${dir}/cc-inspect.py`, '--claude-dir', dir, '--from', '2026-03-01', '--to', '2026-03-31', '--json'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 12000 });
        const [s] = JSON.parse(out);
        expect(s).toMatchObject({ input_tokens: 20, output_tokens: 200, cache_read_tokens: 2000, cache_creation_tokens: 1000, models_used: { 'claude-opus-4-6': 2 }, tool_counts: { Read: 1 }, user_interruptions: 1, slash_commands: { '/clear': 1 } });
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    },
  }],
};
