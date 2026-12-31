// The engines are stand-ins, so what is tested is the page around them. The OCR stand-in takes
// 600 ms and reads every image as its size ("read 300x100"), which shows a mix-up between files;
// the speech stand-in takes 3 s and hears two segments.
const fs = require('fs');
const FAKE_OCR = `window.TESS_OCR_URL = 'data:text/javascript,' + encodeURIComponent('export async function createReader() { return { name: "stand-in", async read(c) { const text = "read " + c.width + "x" + c.height; await new Promise(r => setTimeout(r, 600)); return { items: [{ text, confidence: 0.99, box: { x: 10, y: 10, width: 100, height: 20 } }], meanConf: 0.99 }; } }; }');`;
const FAKE_ASR = 'data:text/javascript,' + encodeURIComponent(`onmessage = async e => {
  if (e.data.type === "load") return postMessage({ type: "ready", model: e.data.model });
  await new Promise(r => setTimeout(r, 3000));
  postMessage({ type: "complete", text: "", chunks: [{ timestamp: [0, 1.2], text: " Hello there." }, { timestamp: [1.2, 2], text: " Goodbye." }], elapsed: 1 });
}`);
const libraries = async ({ mock }) => {
  await mock('https://esm.sh/ppu-paddle-ocr@**', { contentType: 'text/javascript', body: 'export class PaddleOcrService {}' });
  await mock('https://esm.sh/pdfjs-dist@**', { contentType: 'text/javascript', body: 'export const GlobalWorkerOptions = {}; export const getDocument = () => ({ promise: Promise.reject(new Error("Invalid PDF structure.")) });' });
};
const OCR = { url: '/web-utilities/anything-to-text.html?mode=ocr&ocr=tesseract', init: FAKE_OCR, before: libraries };
const ASR = { url: '/web-utilities/anything-to-text.html?mode=transcribe&asr=tiny&packworker=' + encodeURIComponent(FAKE_ASR), before: libraries };
const picture = async (page, name, w, h) => ({ name, mimeType: 'image/png', buffer: Buffer.from(await page.evaluate(async ([w, h]) => {
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
  return [...new Uint8Array(await (await c.convertToBlob()).arrayBuffer())];
}, [w, h])) });
// two seconds of a 220 Hz tone, loud enough to pass for speech
const tone = (name, seconds = 2) => {
  const n = 16000 * seconds, b = Buffer.alloc(44 + 2 * n);
  b.write('RIFF', 0); b.writeUInt32LE(36 + 2 * n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(2 * n, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(12000 * Math.sin(i * 220 * 2 * Math.PI / 16000)), 44 + 2 * i);
  return { name, mimeType: 'audio/wav', buffer: b };
};
// a microphone that hears the same tone
const FAKE_MIC = `window.__mics = []; navigator.mediaDevices.getUserMedia = async () => {
  if (window.__refuse) throw new DOMException('Permission denied', 'NotAllowedError');
  const c = new AudioContext(), o = c.createOscillator(), g = c.createGain(), d = c.createMediaStreamDestination();
  o.frequency.value = 220; g.gain.value = 0.4; o.connect(g).connect(d); o.start(); window.__mics.push(d.stream); return d.stream; };`;
const ready = page => page.waitForFunction(() => /^Ready/.test(document.querySelector('#status').textContent));
// textContent, because innerText is empty for a card below the screen (content-visibility: auto skips it)
const cards = page => page.$$eval('#pages .page', ds => ds.map(d => [d.querySelector('.pg-name').textContent, d.querySelector('.badge').textContent, d.querySelector('.out').textContent]));
const save = async (page, button) => {
  const [d] = await Promise.all([page.waitForEvent('download'), page.click(button)]);
  return { name: d.suggestedFilename(), text: fs.readFileSync(await d.path(), 'utf8') };
};
module.exports = {
  page: '/web-utilities/anything-to-text.html',
  checks: [{
    name: 'an image is read and exported as .txt, .md, .json and .html',
    ...OCR, phone: true,
    async run({ page, expect }) {
      await ready(page);
      await page.setInputFiles('#file', await picture(page, 'note <b>.png', 300, 100));
      await expect(page.locator('#status')).toHaveText('Done.', { timeout: 12000 });
      expect(await cards(page)).toEqual([['note <b>.png', 'done', 'read 300x100']]);
      expect((await save(page, '#txt')).text).toBe('=== note <b>.png ===\nread 300x100');
      expect((await save(page, '#md')).text).toContain('read 300x100');
      const [p] = JSON.parse((await save(page, '#json')).text);
      expect([p.image, p.text, p.page_px, p.segments[0].bbox]).toEqual(['note <b>.png', 'read 300x100', { w: 300, h: 100 }, [0.03333, 0.1, 0.33333, 0.2]]);
      expect((await save(page, '#html')).text).toContain('note &lt;b&gt;.png');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    },
  }, {
    name: 'files added during a run are read in turn, and Clear waits for the run to end',
    ...OCR,
    async run({ page, expect, sleep }) {
      await ready(page);
      await page.setInputFiles('#file', [await picture(page, 'a.png', 300, 100), await picture(page, 'b.png', 200, 150)]);
      await sleep(250);
      await page.setInputFiles('#file', await picture(page, 'c.png', 120, 90));
      await expect(page.locator('#pages .page')).toHaveCount(3);
      expect(await page.evaluate(() => ['#stop', '#clear'].map(q => document.querySelector(q).disabled))).toEqual([false, true]);
      await expect(page.locator('#status')).toHaveText('Done.', { timeout: 12000 });
      expect(await cards(page)).toEqual([['a.png', 'done', 'read 300x100'], ['b.png', 'done', 'read 200x150'], ['c.png', 'done', 'read 120x90']]);
      await page.click('#clear');
      expect(await cards(page)).toEqual([]);
    },
  }, {
    name: 'a file added while a turned page is read again is read too',
    ...OCR,
    async run({ page, expect }) {
      await ready(page);
      await page.setInputFiles('#file', await picture(page, 'a.png', 300, 100));
      await expect(page.locator('#status')).toHaveText('Done.', { timeout: 12000 });
      await page.click('.rot[data-deg="90"]');
      await expect(page.locator('#stop')).toBeEnabled();
      await page.setInputFiles('#file', await picture(page, 'b.png', 200, 150));
      await expect.poll(() => cards(page), { timeout: 9000 }).toEqual([['a.png', 'done', 'read 100x300'], ['b.png', 'done', 'read 200x150']]);
    },
  }, {
    name: 'a PDF gives its text, and Clear takes its pages away again',
    ...OCR, before: undefined, live: true,   // the real pdf.js: Clear broke when version 6 dropped a method
    async run({ page, expect }) {
      await ready(page);
      const words = 'The quick brown fox jumps over the lazy dog 0123456789', draw = `BT /F1 10 Tf 20 50 Td (${words}) Tj ET`;
      const pdf = `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 100]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length ${draw.length}>>stream\n${draw}\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n`;
      await page.setInputFiles('#file', { name: 'fox.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf) });
      await expect(page.locator('#status')).toHaveText('Done.', { timeout: 12000 });
      expect(await cards(page)).toEqual([['fox.pdf p.1', 'done', words]]);
      await page.click('#clear');
      expect(await cards(page)).toEqual([]);
      await expect(page.locator('#clear')).toBeDisabled();
    },
  }, {
    name: 'a PDF that cannot be opened says so on its own card while the other file is read',
    ...OCR,
    async run({ page, expect }) {
      await ready(page);
      await page.setInputFiles('#file', [{ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 nothing') }, await picture(page, 'a.png', 300, 100)]);
      await expect(page.locator('#status')).toHaveText('Done.', { timeout: 12000 });
      expect(await cards(page)).toEqual([['broken.pdf', 'error', 'Invalid PDF structure.'], ['a.png', 'done', 'read 300x100']]);
    },
  }, {
    name: 'a recording dropped during a transcription does not end it, and downloads keep the name of the file they came from',
    ...ASR,
    async run({ page, expect }) {
      await page.setInputFiles('#file', tone('first.wav'));
      await page.click('#tr-run');
      await expect(page.locator('#tr-status')).toContainText('Transcribing', { timeout: 9000 });
      await page.setInputFiles('#file', tone('second.wav'));
      await expect(page.locator('#tr-status')).toContainText('Done in', { timeout: 9000 });
      expect(await save(page, '#dl-txt')).toEqual({ name: 'first.txt', text: 'Hello there. Goodbye.' });
      const srt = await save(page, '#dl-srt');
      expect(srt.name).toBe('first.srt');
      expect(srt.text).toContain('1\n00:00:00,000 --> 00:00:01,200\nHello there.\n\n2\n00:00:01,200 --> ');
    },
  }, {
    name: 'a recording that cannot be decoded leaves its error up while the model is still downloading',
    ...ASR,
    url: '/web-utilities/anything-to-text.html?mode=transcribe&asr=tiny&packworker=' + encodeURIComponent('data:text/javascript,' + encodeURIComponent(`onmessage = () => {
      let n = 0; setInterval(() => postMessage({ type: "download", payload: { status: "progress", file: "model.bin", loaded: ++n * 1e6, total: 1e9 } }), 100);
    }`)),
    async before({ mock }) { await libraries({ mock }); await mock('https://cdn.jsdelivr.net/npm/@ffmpeg/**', { status: 404 }); },
    async run({ page, expect, sleep }) {
      await page.setInputFiles('#file', { name: 'noise.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('not audio') });
      await page.click('#tr-run');
      await expect(page.locator('#tr-status .err')).toContainText('Audio extraction failed', { timeout: 9000 });
      await sleep(600);
      await expect(page.locator('#tr-status')).toContainText('Audio extraction failed');
    },
  }, {
    name: 'without WebGPU a recording goes to TinyASR, whose late download is shown and whose language is named',
    url: '/web-utilities/anything-to-text.html?mode=transcribe&tinyworker=' + encodeURIComponent('data:text/javascript,' + encodeURIComponent(`onmessage = async e => {
      const m = e.data, wait = ms => new Promise(r => setTimeout(r, ms));
      if (m.type === "load") return postMessage({ type: "ready", model: m.model });
      postMessage({ type: "download", payload: { status: "progress", file: "no.tzf", loaded: 1e7, total: 4e7 } }); await wait(1500);
      postMessage({ type: "download", payload: { status: "progress", file: "no.tzf", loaded: 4e7, total: 4e7 } }); await wait(500);
      postMessage({ type: "complete", text: "", chunks: [{ timestamp: [0, 1.2], text: " " + m.language + " " + m.first }], elapsed: 1, language: "no" });
    }`)),
    init: 'delete Navigator.prototype.gpu;', before: libraries,
    async run({ page, expect }) {
      await expect(page.locator('#model')).toHaveValue('pack:tinyasr');
      await expect(page.locator('#device')).toContainText('CPU');
      await expect(page.locator('#task input[value="translate"]')).toBeDisabled();
      await page.setInputFiles('#file', tone('first.wav'));
      await page.click('#tr-run');
      await expect(page.locator('#tr-status')).toContainText('Downloading the model for this language', { timeout: 9000 });
      await expect(page.locator('#tr-status')).toContainText('Done in', { timeout: 9000 });
      await expect(page.locator('#metaline')).toContainText('language no');
      expect((await save(page, '#dl-txt')).text).toBe('auto true');
    },
  }, {
    name: 'Scan on a computer shows the camera, and the picture taken is read',
    ...OCR,
    async run({ page, expect }) {
      await ready(page);
      await expect(page.locator('#record')).toBeHidden();   // an OCR link offers the camera only
      await page.click('#scan');
      await page.keyboard.press('Escape');
      await expect(page.locator('#camera')).toBeHidden();
      await page.click('#scan');
      await page.click('#camera-take');
      await expect(page.locator('#camera')).toBeHidden();
      await expect(page.locator('#status')).toHaveText('Done.', { timeout: 12000 });
      const [[name, badge, text]] = await cards(page);
      expect([badge, /^scan-[\d-]+\.jpg$/.test(name), /^read \d{3,}x\d{3,}$/.test(text)]).toEqual(['done', true, true]);
      expect(await page.evaluate(() => document.querySelector('#camera-view').srcObject)).toBeNull();
    },
  }, {
    name: 'Scan on a phone opens the camera app, and its picture gets a name of its own',
    ...OCR, phone: true,
    async run({ page, expect }) {
      await ready(page);
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.tap('#scan')]);
      expect(await chooser.element().getAttribute('capture')).toBe('environment');
      await chooser.setFiles(await picture(page, 'image.png', 300, 100));
      await expect(page.locator('#status')).toHaveText('Done.', { timeout: 12000 });
      const [[name, , text]] = await cards(page);
      expect([/^scan-[\d-]+\.png$/.test(name), text]).toEqual([true, 'read 300x100']);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    },
  }, {
    name: 'Record transcribes on Stop, offers the audio, and leaves a running transcription alone',
    ...ASR, phone: true, init: FAKE_MIC,
    async run({ page, expect, sleep }) {
      await expect(page.locator('#scan')).toBeHidden();
      await page.tap('#record');
      await expect(page.locator('#record')).toContainText('Stop · 0:02', { timeout: 6000 });
      await page.tap('#record');
      await expect(page.locator('#record')).toHaveText('Record');
      await expect(page.locator('#tr-status')).toContainText('Transcribing', { timeout: 9000 });
      const first = await page.locator('#recordings a').getAttribute('download');
      expect(first).toMatch(/^recording-[\d-]+\.(webm|m4a)$/);
      await page.tap('#record');
      await sleep(800);
      await page.tap('#record');
      await expect(page.locator('#route-note')).toContainText('Press Transcribe when the current transcription is done');
      await expect(page.locator('#tr-status')).toContainText('Done in', { timeout: 9000 });
      const txt = await save(page, '#dl-txt');
      expect([txt.name.replace(/txt$/, ''), txt.text]).toEqual([first.replace(/(webm|m4a)$/, ''), 'Hello there. Goodbye.']);
      expect(await page.evaluate(() => window.__mics.every(s => s.getTracks().every(t => t.readyState === 'ended')))).toBe(true);
    },
  }, {
    name: 'every recording keeps its save link, and a corrected transcript is not replaced unasked',
    ...ASR, init: FAKE_MIC,
    async run({ page, expect, sleep }) {
      const record = async () => { await page.click('#record'); await expect(page.locator('#scan')).toBeDisabled(); await sleep(1800); await page.click('#record'); };
      await page.evaluate(() => { document.querySelector('#scan').hidden = false; });
      await record();
      await expect(page.locator('#tr-status')).toContainText('Done in', { timeout: 9000 });
      await page.locator('#segments [contenteditable]').first().fill('My correction.');
      await record();
      await expect(page.locator('#route-note')).toContainText('You have corrected the transcript');
      expect((await save(page, '#dl-txt')).text).toBe('My correction. Goodbye.');
      await page.setInputFiles('#file', tone('other.wav'));
      await expect(page.locator('#recordings a')).toHaveCount(2);
      const sizes = await page.evaluate(() => Promise.all([...document.querySelectorAll('#recordings a')].map(async a => (await (await fetch(a.href)).blob()).size)));
      expect(sizes.every(n => n > 500)).toBe(true);
    },
  }, {
    name: 'Scan cancelled before the camera starts, then opened again, leaves no camera on',
    ...OCR, init: `window.__cams = []; const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async c => { await new Promise(r => setTimeout(r, 600)); const s = await gum(c); window.__cams.push(s); return s; };`,
    async run({ page, expect }) {
      await ready(page);
      await page.click('#scan');
      await page.keyboard.press('Escape');
      await page.click('#scan');
      await expect(page.locator('#camera-take')).toBeEnabled({ timeout: 6000 });
      await page.click('#camera button[value=""]');
      await expect(page.locator('#camera')).toBeHidden();
      expect(await page.evaluate(() => window.__cams.map(s => s.getVideoTracks()[0].readyState))).toEqual(['ended', 'ended']);
    },
  }, {
    name: 'Stop ends a model download for good, and the next run starts again',
    phone: true,
    url: '/web-utilities/anything-to-text.html?mode=transcribe&asr=tiny&packworker=' + encodeURIComponent('data:text/javascript,' + encodeURIComponent(`onmessage = () => {
      let n = 0; setInterval(() => postMessage({ type: "download", payload: { status: "progress", file: "model.bin", loaded: ++n * 1e6, total: 1e9 } }), 50);
    }`)),
    async before({ mock }) { await libraries({ mock }); await mock('https://huggingface.co/**', { status: 404 }); await mock('https://experiments.austegard.com/tinyasr-web/**', { status: 404 }); },
    async run({ page, expect, sleep }) {
      const status = page.locator('#tr-status'), stop = page.locator('#tr-stop');
      await expect(stop).toBeHidden();
      await page.setInputFiles('#file', tone('first.wav'));
      for (let i = 0; i < 2; i++) {
        await page.tap('#tr-run');
        await expect(status).toContainText('Downloading model', { timeout: 9000 });
        await stop.tap();
        await expect(status).toHaveText('Stopped.');
        await sleep(500);
        await expect(status).toHaveText('Stopped.');   // no replacement model, no late progress
        await expect(stop).toBeHidden();
        await expect(page.locator('#bar')).not.toHaveClass(/show/);
        expect(page.workers().length).toBe(0);
      }
    },
  }, {
    name: 'Stop keeps the part already transcribed, and that part can still be compared',
    url: '/web-utilities/anything-to-text.html?mode=transcribe&asr=tiny&packworker=' + encodeURIComponent('data:text/javascript,' + encodeURIComponent(`let n = 0; onmessage = e => {
      if (e.data.type === "load") return postMessage({ type: "ready", model: e.data.model });
      if (n++ === 0) postMessage({ type: "complete", text: "", chunks: [{ timestamp: [0, 1.2], text: " Part one." }], elapsed: 1 }); }`)),
    before: libraries,
    async run({ page, expect }) {
      const status = page.locator('#tr-status');
      await page.setInputFiles('#file', tone('long.wav', 70));
      await page.click('#tr-run');
      await expect(page.locator('#segments')).toContainText('Part one.', { timeout: 9000 });
      await page.click('#tr-stop');
      await expect(status).toHaveText('Stopped. The transcript up to that point is below.');
      expect((await save(page, '#dl-txt')).text).toBe('Part one.');
      await page.selectOption('#asr-vs', 'pack:small');
      await expect(status).toContainText('Compared with Whisper small', { timeout: 9000 });
      await expect(page.locator('#cmp-stat')).toHaveText('The two models agree everywhere');
    },
  }, {
    name: 'a large model that does not load is replaced by TinyASR, with nothing else downloaded',
    url: '/web-utilities/anything-to-text.html?mode=transcribe&asr=turbo&packworker=' + encodeURIComponent('data:text/javascript,' + encodeURIComponent('onmessage = () => postMessage({ type: "error", message: "out of memory" });'))
      + '&tinyworker=' + encodeURIComponent('data:text/javascript,' + encodeURIComponent(`onmessage = e => postMessage(e.data.type === "load"
      ? { type: "ready", model: e.data.model } : { type: "complete", text: "", chunks: [{ timestamp: [0, 1.2], text: " small" }], elapsed: 1, language: "en" });`)),
    async before({ page, mock }) { await libraries({ mock }); page.__big = []; page.context().on('request', r => { if (/huggingface|transformers/.test(r.url())) page.__big.push(r.url()); }); },
    async run({ page, expect }) {
      await page.setInputFiles('#file', tone('talk.wav'));
      await page.click('#tr-run');
      await expect(page.locator('#tr-status')).toContainText('Done in', { timeout: 9000 });
      await expect(page.locator('#metaline')).toContainText('TinyASR');
      expect(page.__big).toEqual([]);
    },
  }, {
    name: 'an address that names an ONNX model lists the ONNX models and selects it',
    url: '/web-utilities/anything-to-text.html?mode=transcribe&asr=onnx-base', before: libraries,
    async run({ page, expect }) {
      await expect(page.locator('#model')).toHaveValue('onnx-community/whisper-base');
      await expect(page.locator('#model option:checked')).toContainText('Whisper base, original ONNX');
    },
  }, {
    name: 'a recording gets the small model, a file the one for its language and task, until a model is chosen',
    url: '/web-utilities/anything-to-text.html?mode=transcribe&tinyworker=' + encodeURIComponent('data:text/javascript,' + encodeURIComponent(`onmessage = e => postMessage(e.data.type === "load" ? { type: "ready", model: e.data.model } : { type: "complete", text: "", chunks: e.data.type === "identify" ? [] : [{ timestamp: [0, 1.2], text: " small" }], elapsed: 1, language: "en" });`)),
    init: FAKE_MIC, before: libraries,
    async run({ page, expect, sleep }) {
      const model = page.locator('#model'), rec = page.locator('#record');
      await expect(model).toHaveValue('pack:cohere');
      await rec.click();
      await expect(rec).toContainText('Stop');
      await expect(model).toHaveValue('pack:tinyasr');
      await sleep(1500);
      await rec.click();
      await expect(page.locator('#tr-status')).toContainText('Done in', { timeout: 9000 });
      expect((await save(page, '#dl-txt')).text).toBe('small');
      expect(page.url()).not.toContain('asr=');   // only a chosen model goes in the address
      await page.setInputFiles('#file', tone('talk.wav'));
      await expect(model).toHaveValue('pack:cohere');
      await page.selectOption('#lang', 'no');
      await expect(model).toHaveValue('pack:turbo');
      await page.selectOption('#lang', 'fr');
      await expect(model).toHaveValue('pack:cohere');
      await page.check('#task input[value="translate"]');
      await expect(model).toHaveValue('pack:turbo');
      await page.check('#task input[value="transcribe"]');
      await expect(model).toHaveValue('pack:cohere');
      await model.selectOption('pack:small');
      expect(page.url()).toContain('asr=small');
      await rec.click();
      await expect(rec).toContainText('Stop');
      await expect(model).toHaveValue('pack:small');
    },
  }, {
    name: 'a German file on Auto-detect goes to Cohere',
    url: '/web-utilities/anything-to-text.html?mode=transcribe&cohereworker=' + encodeURIComponent('data:text/javascript,' + encodeURIComponent(`onmessage = e => postMessage(e.data.type === "load" ? { type: "ready", model: e.data.model } : { type: "complete", text: "", chunks: [{ timestamp: [0, 1.2], text: " by cohere" }], elapsed: 1 });`))
      + '&packworker=' + encodeURIComponent('data:text/javascript,' + encodeURIComponent(`onmessage = e => postMessage(e.data.type === "load" ? { type: "ready", model: e.data.model } : { type: "complete", text: "", chunks: [{ timestamp: [0, 1.2], text: " by whisper" }], elapsed: 1 });`))
      + '&tinyworker=' + encodeURIComponent('data:text/javascript,' + encodeURIComponent(`onmessage = e => postMessage(e.data.type === "load" ? { type: "ready", model: e.data.model } : { type: "complete", text: "", chunks: e.data.type === "identify" ? [] : [{ timestamp: [0, 1.2], text: " small" }], elapsed: 1, language: "de" });`)),
    before: libraries,
    async run({ page, expect }) {
      await page.setInputFiles('#file', tone('talk.wav'));
      await page.click('#tr-run');
      await expect(page.locator('#tr-status')).toContainText('Done in', { timeout: 9000 });
      expect((await save(page, '#dl-txt')).text).toBe('by cohere');
      await expect(page.locator('#model')).toHaveValue('pack:cohere');
    },
  }, {
    name: 'a Norwegian file on Auto-detect goes to Whisper turbo',
    url: '/web-utilities/anything-to-text.html?mode=transcribe&cohereworker=' + encodeURIComponent('data:text/javascript,' + encodeURIComponent(`onmessage = e => postMessage(e.data.type === "load" ? { type: "ready", model: e.data.model } : { type: "complete", text: "", chunks: [{ timestamp: [0, 1.2], text: " by cohere" }], elapsed: 1 });`))
      + '&packworker=' + encodeURIComponent('data:text/javascript,' + encodeURIComponent(`onmessage = e => postMessage(e.data.type === "load" ? { type: "ready", model: e.data.model } : { type: "complete", text: "", chunks: [{ timestamp: [0, 1.2], text: " by whisper" }], elapsed: 1 });`))
      + '&tinyworker=' + encodeURIComponent('data:text/javascript,' + encodeURIComponent(`onmessage = e => postMessage(e.data.type === "load" ? { type: "ready", model: e.data.model } : { type: "complete", text: "", chunks: e.data.type === "identify" ? [] : [{ timestamp: [0, 1.2], text: " small" }], elapsed: 1, language: "no" });`)),
    before: libraries,
    async run({ page, expect }) {
      await page.setInputFiles('#file', tone('talk.wav'));
      await page.click('#tr-run');
      await expect(page.locator('#tr-status')).toContainText('Done in', { timeout: 9000 });
      expect((await save(page, '#dl-txt')).text).toBe('by whisper');
      await expect(page.locator('#model')).toHaveValue('pack:turbo');
    },
  }, {
    name: 'a refused microphone is explained, and Record works again after it',
    ...ASR, init: FAKE_MIC + 'window.__refuse = true;',
    async run({ page, expect }) {
      await page.click('#record');
      await expect(page.locator('#route-note')).toContainText('not allowed to use the microphone');
      await page.evaluate(() => { window.__refuse = false; });
      await page.click('#record');
      await expect(page.locator('#record')).toContainText('Stop');
    },
  }, {
    name: 'the credits popup names every model in the menus, and a tap outside closes it',
    phone: true, init: 'delete HTMLDialogElement.prototype.closedBy;',
    async run({ page, expect }) {
      await page.tap('#credits-open');
      const text = await page.locator('#credits').innerText();
      const models = await page.evaluate(() => [...document.querySelectorAll('#tier option, #model option')].map(o => o.textContent.trim().split(/[\s(]/)[0]));
      expect(models.length).toBeGreaterThan(8);
      expect(await page.locator('#model option').allTextContents().then(o => o.map(t => t.split(' — ')[0]))).toEqual(
        ['Whisper large-v3-turbo', 'Whisper small', 'Whisper base', 'Whisper tiny', 'Cohere Transcribe 2 Nano', 'TinyASR']);
      expect([...new Set(models)].filter(m => !text.includes(m))).toEqual([]);
      await page.touchscreen.tap(4, 4);
      await expect(page.locator('#credits')).toBeHidden();
    },
  }, {
    name: 'a file name with markup is shown as text, and an edited .txt keeps its lines',
    ...ASR,
    async run({ page, expect, sleep }) {
      const evil = '<img src=x onerror="window.__xss=1">';
      await page.setInputFiles('#file', tone(evil + '.wav'));
      await expect(page.locator('#filemeta')).toContainText(evil);
      await page.click('#tab-edit');
      await page.setInputFiles('#edit-audio', tone(evil + '.wav'));
      await page.setInputFiles('#edit-transcript', { name: evil + '.txt', mimeType: 'text/plain', buffer: Buffer.from('First line\nSecond line æøå\n') });
      await sleep(300);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
      await page.click('#edit-load');
      await expect(page.locator('#edit-status')).toContainText('Loaded 2 segment', { timeout: 9000 });
      expect((await save(page, '#dl-txt')).text).toBe('First line\nSecond line æøå');
    },
  }],
};
