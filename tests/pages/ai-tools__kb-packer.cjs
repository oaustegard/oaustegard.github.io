// The packer's output is judged by the two searchers it ships: the zip is unpacked and both are run.
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');

const DOCS = [
  { name: 'ravens.md', text: '# Ravens\n\nHuginn and Muninn are the two ravens of Odin. They fly over the world every morning and return with news.' },
  { name: 'boats.txt', text: 'Boats\n\nA rowboat in Austegardsfjæra needs a mooring, oars and a bailer. Færder lighthouse stands south of Tønsberg. 🚣' },
];
const upload = (docs) => docs.map((d) => ({ name: d.name, mimeType: 'text/plain', buffer: Buffer.from(d.text) }));

async function build(page) {
  await page.click('#build');
  await page.waitForSelector('#status.ok, #status.warn');
  const status = await page.innerText('#status');
  if (!(await page.locator('a.dl').count())) throw new Error('no download link; the page says: ' + status);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('a.dl')]);
  return { status, name: dl.suggestedFilename(), zip: fs.readFileSync(await dl.path()) };
}
// The zip is stored, not compressed, so its local headers can be walked directly.
function unpack(zip) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-')), names = [];
  for (let p = 0; zip.readUInt32LE(p) === 0x04034b50;) {
    const size = zip.readUInt32LE(p + 18), n = zip.readUInt16LE(p + 26), at = p + 30 + n + zip.readUInt16LE(p + 28);
    const name = zip.toString('utf8', p + 30, p + 30 + n);
    names.push(name);
    fs.mkdirSync(path.join(dir, path.dirname(name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), zip.subarray(at, at + size));
    p = at + size;
  }
  return { dir, names };
}

module.exports = {
  page: '/ai-tools/kb-packer.html',
  checks: [{
    name: 'two files become a .skill whose own Node and Python searchers find the right one',
    async run({ page, expect }) {
      await page.setInputFiles('#picker', upload(DOCS));
      await expect(page.locator('#filelist li')).toHaveCount(2);
      await page.fill('#name', 'my notes');
      const { status, name, zip } = await build(page);
      expect(status).toContain('Built 2 chunks from 2 file(s)');
      expect(name).toBe('my-notes.skill');
      const { dir, names } = unpack(zip);
      expect(names.sort()).toEqual(['SKILL.md', 'chunks.jsonl', 'index.json', 'search.js', 'search.py'].map((f) => `my-notes/${f}`).sort());
      const kb = path.join(dir, 'my-notes');
      const search = (cmd, file, q) => execFileSync(cmd, [path.join(kb, file), '--query', q, '--core', q, '--k', '1'], { encoding: 'utf8' });
      for (const [cmd, file] of [['node', 'search.js'], ['python3', 'search.py']]) {
        expect(search(cmd, file, 'Odin')).toContain('ravens.md#chunk-0');
        expect(search(cmd, file, 'Tønsberg')).toContain('boats.txt#chunk-0');
      }
      fs.rmSync(dir, { recursive: true, force: true });
    },
  }, {
    name: 'a file name is shown as text, never run as HTML',
    async run({ page, expect, sleep }) {
      const name = '<img src=x onerror="window.__xss=1">.txt';
      await page.setInputFiles('#picker', upload([{ name, text: DOCS[0].text }]));
      await expect(page.locator('#filelist li')).toContainText(name);
      await sleep(300);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }, {
    name: 'a dropped folder of 130 files is staged whole, not only its first 100',
    async run({ page, ctx, expect }) {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kbdrop-')), dir = path.join(root, 'notes');
      fs.mkdirSync(dir);
      for (let i = 0; i < 130; i++) fs.writeFileSync(path.join(dir, `n${i}.txt`), `Note ${i}\n\nThe text of note number ${i} is about topic${i}.`);
      const box = await page.locator('#drop').boundingBox(), cdp = await ctx.newCDPSession(page);
      const at = { x: box.x + 40, y: box.y + 20, data: { items: [], files: [dir], dragOperationsMask: 1 } };
      for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, ...at });
      await expect(page.locator('#status')).toContainText('file(s) staged');
      expect(await page.innerText('#status')).toContain('130 file(s) staged');
      fs.rmSync(root, { recursive: true, force: true });
    },
  }],
};
