// Mac Hack VI. __mh is the page's own hook: state() gives the position, squareClient() a square's place on the page.
const sq = u => (u.charCodeAt(0) - 97) + (u.charCodeAt(1) - 49) * 16;
const saved = (S, moves) => `if (!localStorage.getItem('machack-v1')) localStorage.setItem('machack-v1', JSON.stringify(${JSON.stringify({ S: { hc: 0, depth: 2, tourn: 0, full: true, rate: 32, sound: false, desc: false, p7: true, book: false, ...S }, moves: moves ? moves.split(' ') : [] })}))`;
const state = page => page.evaluate(() => __mh.state());
async function tap(page, u, touch) {
  const p = await page.evaluate(s => __mh.squareClient(s), sq(u));
  if (touch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y);
}
module.exports = {
  page: '/games/machack/',
  checks: [{
    name: 'a move gets a legal reply, TAKE BACK undoes both, and a reload resumes the game',
    init: saved({}, ''), timeout: 40000,
    async run({ page, expect }) {
      await page.waitForFunction(() => window.__mh);
      await tap(page, 'e2'); await tap(page, 'e5'); expect((await state(page)).plies).toBe(0);
      await tap(page, 'e2'); await tap(page, 'e4');
      await page.waitForFunction(() => __mh.state().plies === 2 && !__mh.state().thinking);
      const fen = (await state(page)).fen;
      await page.reload(); await page.waitForFunction(() => window.__mh);
      expect((await state(page)).fen).toBe(fen);
      await page.click('#bBack'); expect((await state(page)).plies).toBe(0);
    },
  }, {
    name: 'on a phone a pawn on the last rank asks for a piece and under-promotes to a knight',
    phone: true, init: saved({}, 'a2a4 b7b5 a4b5 a7a6 b5a6 h7h5 a6a7 h5h4'), timeout: 40000,
    async run({ page, expect }) {
      await page.waitForFunction(() => window.__mh && __mh.state().plies === 8);
      await tap(page, 'a7', true); await tap(page, 'b8', true);
      await expect(page.locator('#promo')).toBeVisible();
      await page.tap('#promo [data-pr="2"]');
      await expect(page.locator('#promo')).toBeHidden();
      expect(await page.evaluate(() => [__mh.G.moves[8].pr, __mh.E.board[0x71]])).toEqual([2, 2]);
    },
  }, {
    name: 'pressing NEW GAME twice while the book is on does not make White move twice',
    init: saved({ hc: 1, book: true }, 'e2e4'),
    async run({ page, expect, sleep }) {
      await page.waitForFunction(() => window.__mh);
      await page.evaluate(() => { const b = document.getElementById('bNew'); b.click(); b.click(); });
      await page.waitForFunction(() => __mh.G.moves.length > 0); await sleep(1200);
      const s = await state(page);
      expect([s.plies, s.side]).toEqual([1, 1]);
    },
  }, {
    name: 'the third occurrence of a position is a draw, also when it first arose from a pawn move',
    init: saved({}, 'e2e4 e7e5 g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8'),
    async run({ page, expect }) {
      await page.waitForFunction(() => window.__mh);
      expect((await state(page)).over).toBe('repetition');
    },
  }, {
    name: 'on a phone, scrolling with a finger that lands on the board does not play a move',
    phone: true, init: saved({}, ''), timeout: 40000,
    async run({ page, ctx, expect, sleep }) {
      await page.waitForFunction(() => window.__mh);
      await tap(page, 'e2', true);
      const p = await page.evaluate(s => __mh.squareClient(s), sq('e4')), cdp = await ctx.newCDPSession(page);
      const touch = (type, dy) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: dy === null ? [] : [{ x: p.x, y: p.y - dy }] });
      await touch('touchStart', 0); for (const dy of [15, 40, 80, 120]) await touch('touchMove', dy); await touch('touchEnd', null);
      await sleep(300);
      expect((await state(page)).plies).toBe(0);
    },
  }, {
    name: 'on a phone held sideways the whole board is on screen',
    viewport: { width: 734, height: 343 }, init: saved({}, ''),
    async run({ page, expect }) {
      await page.waitForFunction(() => window.__mh);
      await page.evaluate(() => document.getElementById('crt').scrollIntoView({ block: 'center' }));
      const ys = await page.evaluate(s => s.map(q => __mh.squareClient(q).y), [sq('a1'), sq('h8')]);
      expect(ys.every(y => y > 10 && y < 333)).toBe(true);
    },
  }, {
    name: 'on iOS, which starts sound only at the end of a tap, tapping the board turns the sound on',
    phone: true,
    init: saved({ sound: true }, '') + `;(() => { let ok = false;
      for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(ev, () => { ok = true; setTimeout(() => { ok = false; }, 0); }, true);
      const R = AudioContext.prototype.resume, S = AudioContext.prototype.suspend, st = new WeakMap(); window.__acs = [];
      window.AudioContext = class extends AudioContext { constructor() { super(); st.set(this, ok); __acs.push(this); } get state() { return st.get(this) ? 'running' : 'suspended'; } resume() { if (ok) { st.set(this, true); return R.call(this); } return Promise.reject(new Error('no gesture')); } }; })()`,
    async run({ page, expect }) {
      await page.waitForFunction(() => window.__mh);
      await tap(page, 'e2', true);
      await page.waitForFunction(() => __acs.length > 0);
      await expect.poll(() => page.evaluate(() => __acs[0].state)).toBe('running');
    },
  }],
};
