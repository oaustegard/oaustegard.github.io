const perms = ['microphone'];
const received = (page) => page.locator('#rxLog .msgbody').first();

module.exports = {
  page: '/modem.html',
  checks: [{
    name: 'the self-test passes in all four densities',
    async run({ page, expect }) {
      await page.click('#testBtn');
      await expect(page.locator('#testStatus')).toContainText('PASS', { timeout: 12000 });
    },
  }, {
    name: 'a message with Norwegian letters and a salt goes from the speaker to the microphone',
    url: '/modem.html?k=8&salt=hemmelig',
    perms,
    timeout: 40000,
    init: () => {
      /* the microphone hears whatever the page plays */
      const connect = AudioNode.prototype.connect;
      let air = null;
      AudioNode.prototype.connect = function (to, ...rest) {
        if (to === this.context.destination) connect.call(this, air = air || this.context.createMediaStreamDestination());
        return connect.call(this, to, ...rest);
      };
      const Context = window.AudioContext;
      navigator.mediaDevices.getUserMedia = async () => { air = air || window.modemContext.createMediaStreamDestination(); return air.stream; };
      window.AudioContext = class extends Context { constructor(...a) { super(...a); window.modemContext = this; } };
    },
    async run({ page, expect }) {
      await page.fill('#sendText', 'blåbærsyltetøy 🫐');
      await page.click('#listenBtn');
      await expect(page.locator('#rxStatus')).toContainText('listening');
      await page.click('#sendBtn');
      await expect(received(page)).toHaveText('blåbærsyltetøy 🫐', { timeout: 20000 });
    },
  }, {
    name: 'a message of 700 bytes at the default density, 42 seconds of sound, is received whole',
    perms,
    timeout: 60000,
    init: () => {
      /* sound goes straight into the page's buffer, and the test decides when the page looks at it */
      window.looks = [];
      window.setInterval = (look) => looks.push(look);
      AudioWorklet.prototype.addModule = async () => {};
      window.AudioWorkletNode = class extends GainNode {
        constructor(ac) { super(ac); this.input = {}; window.hear = (chunk) => this.input.onmessage({ data: chunk }); }
        get port() { return this.input; }
      };
    },
    async run({ page, expect }) {
      await page.click('#listenBtn');
      await expect(page.locator('#rxStatus')).toContainText('listening');
      const text = 'FileDrop reply '.repeat(47).slice(0, 700);
      await page.evaluate(async (text) => {
        const rate = Number(document.getElementById('rxStatus').textContent.match(/(\d+) Hz/)[1]);
        const pcm = AcousticModem.encodeToPcm(new TextEncoder().encode(text), rate);
        const sound = new Float32Array(pcm.length + rate * 2);
        sound.set(pcm, rate);
        const [decode, preview] = looks, half = rate / 2;
        for (let i = 0; i < sound.length; i += half) { hear(sound.slice(i, i + half)); if (i === half * 7) preview(); }
        decode();
      }, text);
      await expect(received(page)).toHaveText(text.trim(), { timeout: 10000 });
    },
  }],
};
