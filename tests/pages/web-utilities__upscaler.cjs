// a stand-in for onnxruntime-web: 4x nearest neighbour, 100 ms a tile
const FAKE_ORT = `export const env = { wasm: {} };
export class Tensor { constructor(type, data, dims) { this.data = data; this.dims = dims; } }
export const InferenceSession = { create: async () => ({ run: async ({ input }) => {
  await new Promise(r => setTimeout(r, 100));
  const [, , h, w] = input.dims, H = h * 4, W = w * 4, data = new Float32Array(3 * H * W);
  for (let c = 0; c < 3; c++) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data[(c * H + y) * W + x] = input.data[(c * h + (y >> 2)) * w + (x >> 2)];
  return { output: { data, dispose() {} } };
} }) };`;
const fakeOrt = ({ mock }) => mock('**/ort.webgpu.min.mjs', { contentType: 'text/javascript', body: FAKE_ORT });
// a PNG with a red left half and a right half of the given colour
const picture = (page, w, h, color) => page.evaluate(async ([w, h, color]) => {
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d');
  x.fillStyle = '#ff0000'; x.fillRect(0, 0, w, h); x.fillStyle = color; x.fillRect(w / 2, 0, w, h);
  return [...new Uint8Array(await (await c.convertToBlob()).arrayBuffer())];
}, [w, h, color]).then(b => Buffer.from(b));
const load = (page, name, buffer) => page.setInputFiles('#file', { name, mimeType: 'image/png', buffer });
const saved = async page => {
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  const b64 = require('fs').readFileSync(await d.path()).toString('base64');
  return { name: d.suggestedFilename(), ...await page.evaluate(async b64 => {
    const b = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
    const x = new OffscreenCanvas(b.width, b.height).getContext('2d'); x.drawImage(b, 0, 0);
    const at = (px, py) => [...x.getImageData(px, py, 1, 1).data].join();
    return { w: b.width, h: b.height, left: at(5, 5), right: at(b.width - 5, b.height - 5) };
  }, b64) };
};
module.exports = {
  page: '/web-utilities/upscaler.html',
  checks: [{
    name: 'a 140 x 60 image comes out as a 560 x 240 PNG with its colours in place, and a reload offers it back',
    before: fakeOrt,
    async run({ page, expect }) {
      await load(page, 'tiny.png', await picture(page, 140, 60, '#0000ff'));
      await page.click('#go');
      await expect(page.locator('#status')).toContainText('Done', { timeout: 20000 });
      expect(await saved(page)).toEqual({ name: 'tiny-x4.png', w: 560, h: 240, left: '255,0,0,255', right: '0,0,255,255' });
      await page.reload();
      await expect(page.locator('#resumeText')).toContainText('A finished 4× result for tiny.png');
    },
  }, {
    name: 'an image chosen while another is being upscaled replaces it',
    before: fakeOrt,
    async run({ page, expect, sleep }) {
      const first = await picture(page, 380, 380, '#0000ff'), second = await picture(page, 60, 40, '#00ff00');
      await load(page, 'first.png', first);
      await page.click('#go');
      await expect(page.locator('#bar')).toHaveClass(/\bon\b/);
      await sleep(300);
      await load(page, 'second.png', second);
      await expect(page.locator('#status')).toContainText('60 × 40 px loaded', { timeout: 10000 });
      await sleep(1500);
      await expect(page.locator('#actions')).not.toHaveClass(/\bon\b/);
      await page.click('#go');
      await expect(page.locator('#meta')).toContainText('60 × 40 → 240 × 160 px', { timeout: 10000 });
      expect(await saved(page)).toEqual({ name: 'second-x4.png', w: 240, h: 160, left: '255,0,0,255', right: '0,255,0,255' });
    },
  }],
};
