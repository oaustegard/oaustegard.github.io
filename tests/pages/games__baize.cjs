// The games run without a GPU: with navigator.gpu gone the page draws its table with Canvas 2D instead.
const init = `Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined });`;
const ready = (page) => page.waitForFunction(() => window.baize?.phase === 'aim' && baize.pre, null, { timeout: 20000 });
const errors = (log) => log.filter(l => l.startsWith('pageerror'));
// Pulls the power strip down by a share of its length and lets go.
async function pull(page, share, back = false) {
  const b = await page.locator('.slot').boundingBox(), x = b.x + b.width / 2, y = b.y + 30; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + b.height * 0.82 * share, { steps: 4 });
  if (back) await page.mouse.move(x, y, { steps: 3 }); await page.mouse.up();
}
const finish = (page) => page.evaluate(() => { baize.clock = 1e3; });
module.exports = {
  page: '/games/baize/',
  checks: [{
    name: 'the menu starts a game, a pull on the power strip plays the break, and the computer answers', init, phone: true,
    async run({ page, expect, log }) {
      await page.locator('.games label', { hasText: '9-ball' }).click(); await page.getByRole('button', { name: 'Play 9-ball' }).click(); await ready(page);
      await expect(page.locator('.now')).toContainText('Break: hit the 1'); await expect(page.locator('.cap.hit')).toContainText('Full ball');
      await pull(page, 0.5, true); expect(await page.evaluate(() => [baize.phase, baize.st.shots])).toEqual(['aim', 0]);      // back to the top cancels
      await pull(page, 0.8); await page.waitForFunction(() => baize.phase === 'play'); expect(await page.evaluate(() => [baize.rec.out.first, baize.rec.shot.V > 3])).toEqual([1, true]); await finish(page);
      await page.waitForFunction(() => baize.st.shots === 1 && baize.phase !== 'play'); await page.evaluate(() => { baize.st.turn = 1; baize.st.choice = null; baize.next(); });
      await page.waitForFunction(() => baize.phase === 'play' && baize.st.shots === 1, null, { timeout: 30000 }); await finish(page); await page.waitForFunction(() => baize.st.shots === 2, null, { timeout: 10000 }); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'the loupes: dragging the tip gives spin, dragging the contact moves the aim by fractions of a millimetre', init, phone: true, url: '/games/baize/?game=eight&play=solo',
    async run({ page, expect, log }) {
      await ready(page); const tip = await page.locator('.loupe.tipl').boundingBox(), cx = tip.x + tip.width / 2, cy = tip.y + tip.height / 2;
      await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 24, cy + 30, { steps: 5 }); await page.mouse.up(); await expect(page.locator('.cap.tipl')).toHaveText(/Draw \d+%, right \d+%/);
      await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 200, cy, { steps: 5 }); await page.mouse.up(); expect(await page.evaluate(() => Math.hypot(baize.shot.side, baize.shot.vert))).toBeLessThan(0.5);   // never past the miscue ring
      await page.evaluate(() => { baize.setTip(0, 0); baize.aimBall(baize.st.balls.st.findIndex((s, i) => i > 0 && baize.pre.ball === i)); }); await expect(page.locator('.cap.hit')).toContainText('Full ball');
      const hit = await page.locator('.loupe.hit').boundingBox(), off = () => page.evaluate(() => baize.pre.off * baize.T.D * 1000), hx = hit.x + hit.width / 2, hy = hit.y + hit.height / 2;
      await page.mouse.move(hx, hy); await page.mouse.down(); await page.mouse.move(hx + 21, hy, { steps: 7 }); await page.mouse.up(); await page.waitForTimeout(100);
      const mm = await off(); expect(mm).toBeGreaterThan(3); expect(mm).toBeLessThan(12); await expect(page.locator('.cap.hit')).toContainText(/cut [\d.]+° left/); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'on the table: a tap aims at a ball, a drag turns the cue, and the white can be placed', init, phone: true, url: '/games/baize/?game=snooker&play=solo&view=top',
    async run({ page, expect, log }) {
      await ready(page); const at = (i) => page.evaluate((i) => { const s = baize.st.balls, r = baize.canvas.getBoundingClientRect(), q = baize.main.place([s.x[i], s.y[i], baize.T.R]); return [q[0] + r.left, q[1] + r.top]; }, i);
      await page.waitForFunction(() => !baize.blend && baize.main.vp); await page.mouse.click(...await at(19)); await page.waitForTimeout(100); expect(await page.evaluate(() => baize.pre.ball)).toBe(19);   // the blue, full in the face
      const a = await page.evaluate(() => baize.shot.aim); await page.mouse.move(200, 200); await page.mouse.down(); await page.mouse.move(240, 200, { steps: 4 }); await page.mouse.up(); expect(await page.evaluate(() => baize.shot.aim)).toBeLessThan(a);
      const w = await at(0); await page.mouse.move(...w); await page.mouse.down(); await page.mouse.move(w[0] - 18, w[1] + 200, { steps: 6 }); await page.mouse.up();
      const p = await page.evaluate(() => [baize.st.balls.x[0], baize.st.balls.y[0], baize.T.W / 2]); expect(p[0]).toBeLessThanOrEqual(0.7371); expect(Math.hypot(p[0] - 0.737, p[1] - p[2])).toBeLessThan(0.2921); expect(errors(log)).toEqual([]);   // still inside the D
    },
  }, {
    name: 'a game left in the middle can be resumed, and the last stroke replayed and taken back', init, url: '/games/baize/?game=english&play=friend',
    async run({ page, expect, log }) {
      await ready(page); await page.keyboard.press('ArrowUp'); await page.keyboard.press(' '); await page.waitForFunction(() => baize.phase === 'play'); await finish(page); await page.waitForFunction(() => baize.st.shots === 1 && baize.phase === 'aim');
      const saved = () => page.evaluate(() => JSON.stringify(baize.saved.st.balls)); const before = await saved(); await page.getByRole('button', { name: /Replay/ }).click(); await page.waitForFunction(() => baize.phase === 'play'); await finish(page); await page.waitForFunction(() => baize.phase === 'aim'); expect(await saved()).toBe(before);
      await page.goto('https://austegard.com/games/baize/'); await page.getByRole('button', { name: 'Resume English billiards' }).click(); await ready(page); expect(await page.evaluate(() => [baize.st.shots, baize.set.who])).toEqual([1, 'friend']); expect(await saved()).toBe(before);
      await pull(page, 0.5); await page.waitForFunction(() => baize.phase === 'play'); await finish(page); await page.waitForFunction(() => baize.st.shots === 2 && ['aim', 'choice'].includes(baize.phase)); await page.evaluate(() => baize.takeBack()); expect(await page.evaluate(() => baize.st.shots)).toBe(1); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'taking a stroke back restores the score, a reload goes on with the game, and the menu does not change it', init, url: '/games/baize/?game=carom&play=friend',
    async run({ page, expect, log }) {
      await ready(page); await page.evaluate(() => { const real = baize.st; baize.undo = { st: JSON.parse(JSON.stringify(baize.saved.st)), quat: baize.pose.quat.slice(), shot: { ...baize.shot }, V: 2 }; real.scores[0] = 3; real.innings[0] = 2; baize.takeBack(); }); expect(await page.evaluate(() => [baize.st.scores, baize.st.innings])).toEqual([[0, 0], [0, 0]]);
      await pull(page, 0.5); await page.waitForFunction(() => baize.phase === 'play'); await finish(page); await page.waitForFunction(() => baize.st.shots === 1 && baize.phase === 'aim'); const seed = await page.evaluate(() => baize.st.seed);
      await page.reload(); await ready(page); expect(await page.evaluate(() => [baize.st.seed, baize.st.shots])).toEqual([seed, 1]);
      await page.getByRole('button', { name: 'Menu' }).click(); await page.locator('dialog label', { hasText: 'Computer' }).click(); await page.getByRole('button', { name: 'Back to the table' }).click(); await expect(page.locator('.bar')).toContainText('Player 2'); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'snooker: the white stays where it was placed, and a free ball is not nominated when the aim is on a red', init, phone: true, url: '/games/baize/?game=snooker&play=friend',
    async run({ page, expect, log }) {
      await ready(page); const pos = () => page.evaluate(() => [baize.st.balls.x[0], baize.st.balls.y[0]].map(v => +v.toFixed(3)));
      await page.evaluate(async () => { const R = await import('/games/baize/rules.js'); R.place(baize.st, 0.6, 1.0); baize.keep(); }); await page.reload(); await ready(page); expect(await pos()).toEqual([0.6, 1]);
      await pull(page, 0.4); await page.waitForFunction(() => baize.phase === 'play'); await finish(page); await page.waitForFunction(() => baize.st.shots === 1 && baize.phase !== 'play'); await page.evaluate(() => baize.takeBack()); expect(await pos()).toEqual([0.6, 1]);
      await page.evaluate(() => { const s = baize.st, b = s.balls; for (let i = 2; i < 16; i++) b.st[i] = 3; Object.assign(s, { free: true, on: 'red', shots: 3, inHand: null }); [b.x[0], b.y[0], b.x[1], b.y[1]] = [1.2, 0.4, 1.8, 0.5]; baize.next(); baize.aimBall(21); baize.aimBall(1); });
      await page.waitForFunction(() => baize.pre?.ball === 1); await pull(page, 0.4); await page.waitForFunction(() => baize.phase === 'play'); await finish(page); await page.waitForFunction(() => baize.phase !== 'play'); expect(await page.evaluate(() => [baize.rec.call.ball ?? null, baize.ruling.foul && /hit the red/.test(baize.ruling.text)])).toEqual([null, false]); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'the table keeps its side while the computer plays, whichever way it shoots, and no sound rings', init, phone: true, url: '/games/baize/?game=eight&play=computer',
    async run({ page, expect, log }) {
      await ready(page); await pull(page, 0.5); await page.waitForFunction(() => baize.phase === 'play'); await finish(page); await page.waitForFunction(() => baize.st.shots === 1 && baize.phase !== 'play');
      for (const aim of [0.3, 3.0, -2.5]) {
        await page.evaluate((aim) => { Object.assign(baize.st, { turn: 1, choice: null, inHand: null, over: null }); baize.next(); clearTimeout(baize.wait); baize.job++; baize.blend = null; baize.shot.aim = aim; baize.touch(); }, aim); const side = () => page.evaluate(() => baize.cam.eye[0] < baize.T.L / 2);
        await page.waitForTimeout(100); expect(await side()).toBe(true); await page.evaluate((aim) => { const n = baize.st.shots; baize.shot.aim = aim; baize.show = { t: -9, from: aim, by: 0, shot: { aim, V: 1, side: 0, vert: 0, elev: 0.03 } }; baize.setPhase('show'); return n; }, aim); await page.waitForFunction(() => baize.phase === 'play'); await page.waitForTimeout(150); expect(await side()).toBe(true); await finish(page); await page.waitForFunction(() => baize.phase !== 'play');
      }
      const ms = await page.evaluate(async () => { const { knock } = await import('/games/baize/sound.js'); return ['ball', 'cue'].map(k => { const d = knock(k, 48000), all = d.reduce((a, v) => a + v * v, 0); let left = all, i = 0; while (left > all / 100) left -= d[i] ** 2, i++; return i / 48; }); });
      expect(ms[0]).toBeLessThan(10); expect(ms[1]).toBeLessThan(20); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'every script of the game is kept for offline play',
    async run({ expect, SITE }) {
      const fs = require('fs'), dir = SITE + '/games/baize/', list = fs.readFileSync(dir + 'sw.js', 'utf8').match(/const FILES = \[([^\]]+)\]/)[1].match(/'[^']+'/g).map(s => s.slice(1, -1));
      const js = (d) => fs.readdirSync(dir + d).filter(f => f.endsWith('.js') && f !== 'sw.js').map(f => d + f); expect([...js(''), ...js('vendor/')].filter(f => !list.includes(f))).toEqual([]); expect(list.filter(f => !fs.existsSync(dir + f))).toEqual([]);
    },
  }],
};
