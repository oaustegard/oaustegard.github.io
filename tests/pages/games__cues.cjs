// The games run without a GPU: with navigator.gpu gone the page draws its table with Canvas 2D instead.
const init = `Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined });`;
const standing = (page) => page.waitForFunction(() => window.cues?.phase === 'aim' && cues.pre && cues.main.vp, null, { timeout: 20000 });
const down = (page) => page.evaluate(() => { cues.setView('cue'); cues.blend = null; cues.touch(); });   // behind the cue, without the walk
const ready = async (page) => { await standing(page); await down(page); };
const errors = (log) => log.filter(l => l.startsWith('pageerror'));
// Pulls the power strip down by a share of its length and lets go.
async function pull(page, share, back = false) {
  await down(page);
  const b = await page.locator('.slot').boundingBox(), x = b.x + b.width / 2, y = b.y + 30; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + b.height * 0.82 * share, { steps: 4 });
  if (back) await page.mouse.move(x, y, { steps: 3 }); await page.mouse.up();
}
const finish = (page) => page.evaluate(() => { cues.clock = 1e3; });
module.exports = {
  page: '/games/cues/',
  checks: [{
    name: 'the menu starts a game, a pull on the power strip plays the break, and the computer answers', init, phone: true,
    async run({ page, expect, log }) {
      await page.locator('.games label', { hasText: '9-ball' }).click(); await page.getByRole('button', { name: 'Play 9-ball' }).click(); await ready(page);
      await expect(page.locator('.now')).toContainText('Break: hit the 1'); await expect(page.locator('.cap.hit')).toContainText('Full ball');
      await pull(page, 0.5, true); expect(await page.evaluate(() => [cues.phase, cues.st.shots])).toEqual(['aim', 0]);      // back to the top cancels
      await pull(page, 0.8); await page.waitForFunction(() => cues.phase === 'play'); expect(await page.evaluate(() => [cues.rec.out.first, cues.rec.shot.V > 3])).toEqual([1, true]); await finish(page);
      await page.waitForFunction(() => cues.st.shots === 1 && cues.phase !== 'play'); await page.evaluate(() => { cues.st.turn = 1; cues.st.choice = null; cues.next(); });
      await page.waitForFunction(() => cues.phase === 'play' && cues.st.shots === 1, null, { timeout: 30000 }); await finish(page); await page.waitForFunction(() => cues.st.shots === 2, null, { timeout: 10000 }); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'the loupes: dragging the tip gives spin, dragging the contact moves the aim by fractions of a millimetre', init, phone: true, url: '/games/cues/?game=eight&play=solo',
    async run({ page, expect, log }) {
      await ready(page); const tip = await page.locator('.loupe.tipl').boundingBox(), cx = tip.x + tip.width / 2, cy = tip.y + tip.height / 2;
      await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 24, cy + 30, { steps: 5 }); await page.mouse.up(); await expect(page.locator('.cap.tipl')).toHaveText(/Draw \d+%, right \d+%/);
      await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 200, cy, { steps: 5 }); await page.mouse.up(); expect(await page.evaluate(() => Math.hypot(cues.shot.side, cues.shot.vert))).toBeLessThan(0.5);   // never past the miscue ring
      await page.evaluate(() => { cues.setTip(0, 0); cues.aimBall(cues.st.balls.st.findIndex((s, i) => i > 0 && cues.pre.ball === i)); }); await expect(page.locator('.cap.hit')).toContainText('Full ball');
      const hit = await page.locator('.loupe.hit').boundingBox(), off = () => page.evaluate(() => cues.pre.off * cues.T.D * 1000), hx = hit.x + hit.width / 2, hy = hit.y + hit.height / 2;
      await page.mouse.move(hx, hy); await page.mouse.down(); await page.mouse.move(hx + 21, hy, { steps: 7 }); await page.mouse.up(); await page.waitForTimeout(100);
      const mm = await off(); expect(mm).toBeGreaterThan(3); expect(mm).toBeLessThan(12); await expect(page.locator('.cap.hit')).toContainText(/cut [\d.]+° left/); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'on the table: a tap aims at a ball, a drag walks round, and the white can be placed', init, phone: true, url: '/games/cues/?game=snooker&play=solo',
    async run({ page, expect, log }) {
      await standing(page); const at = (i) => page.evaluate((i) => { const s = cues.st.balls, r = cues.canvas.getBoundingClientRect(), q = cues.main.place([s.x[i], s.y[i], cues.T.R]); return [q[0] + r.left, q[1] + r.top]; }, i);
      await page.waitForFunction(() => !cues.blend && cues.main.vp); await page.mouse.click(...await at(19)); await page.waitForTimeout(100); expect(await page.evaluate(() => cues.pre.ball)).toBe(19);   // the blue, full in the face
      const see = () => page.evaluate(() => [cues.shot.aim, Math.atan2(-cues.cam.eye[1] + cues.T.W / 2, -cues.cam.eye[0] + cues.T.L / 2)]), a = await see(); await page.mouse.move(60, 250); await page.mouse.down(); await page.mouse.move(160, 250, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(100); const b = await see(); expect(b[0]).toBe(a[0]); expect(Math.abs(b[1] - a[1])).toBeGreaterThan(0.5);   // round the table, with the aim as it was
      const w = await at(0); await page.mouse.move(...w); await page.mouse.down(); await page.mouse.move(w[0] - 18, w[1] + 200, { steps: 6 }); await page.mouse.up();
      const p = await page.evaluate(() => [cues.st.balls.x[0], cues.st.balls.y[0], cues.T.W / 2]); expect(p[0]).toBeLessThanOrEqual(0.7371); expect(Math.hypot(p[0] - 0.737, p[1] - p[2])).toBeLessThan(0.2921); expect(errors(log)).toEqual([]);   // still inside the D
    },
  }, {
    name: 'a game left in the middle can be resumed, and the last stroke replayed and taken back', init, url: '/games/cues/?game=english&play=friend',
    async run({ page, expect, log }) {
      await ready(page); await page.keyboard.press('ArrowUp'); await page.keyboard.press(' '); await page.waitForFunction(() => cues.phase === 'play'); await finish(page); await page.waitForFunction(() => cues.st.shots === 1 && cues.phase === 'aim');
      const saved = () => page.evaluate(() => JSON.stringify(cues.saved.st.balls)); const before = await saved(); await page.getByRole('button', { name: /Replay/ }).click(); await page.waitForFunction(() => cues.phase === 'play'); await finish(page); await page.waitForFunction(() => cues.phase === 'aim'); expect(await saved()).toBe(before);
      await page.goto('https://austegard.com/games/cues/?game=nine'); await page.getByRole('button', { name: 'Resume English billiards' }).click(); await ready(page); expect(await page.evaluate(() => [cues.st.shots, cues.set.who])).toEqual([1, 'friend']); expect(await saved()).toBe(before);
      await pull(page, 0.5); await page.waitForFunction(() => cues.phase === 'play'); await finish(page); await page.waitForFunction(() => cues.st.shots === 2 && ['aim', 'choice'].includes(cues.phase)); await page.evaluate(() => cues.takeBack()); expect(await page.evaluate(() => cues.st.shots)).toBe(1); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'closing the game loses nothing: the aim, the call, a stroke under way, the computer to play, and the last stroke can still be taken back', init, url: '/games/cues/?game=eight&play=friend',
    async run({ page, expect, log }) {
      const open = async () => { await page.goto('about:blank'); await page.goto('https://austegard.com/games/cues/'); await page.waitForFunction(() => window.cues?.st); expect(await page.locator('dialog[open]').count()).toBe(0); };
      const state = () => page.evaluate(() => JSON.parse(JSON.stringify([cues.shot, cues.V, cues.call, cues.stand, cues.st.balls.x, cues.st.balls.y, cues.st.shots, cues.st.turn, Array.from(cues.pose.quat, v => +v.toFixed(3) + 0)])));
      await ready(page); await pull(page, 0.7); await page.waitForFunction(() => cues.phase === 'play'); const end = await page.evaluate(() => [[...cues.rec.end.x], [...cues.rec.end.y]]);
      await open(); await expect(page.locator('#app')).toContainText('Back where you left off'); await page.waitForFunction(() => cues.phase === 'play'); expect(await page.evaluate(() => [[[...cues.rec.end.x], [...cues.rec.end.y]], cues.st.shots])).toEqual([end, 0]);   // the same stroke once more
      await finish(page); await page.waitForFunction(() => cues.st.shots === 1 && ['aim', 'choice'].includes(cues.phase));
      await page.evaluate(() => { const s = cues.st; s.choice = null; s.inHand = null; s.turn = 0; s.phase = 'play'; cues.next(); const i = s.balls.st.findIndex((v, k) => k > 0 && k !== 8 && v === s.balls.st[0]); cues.aimBall(i); cues.callPocket(2); cues.turnBy(0.0123); cues.call = { ball: i, pocket: 2 }; cues.setView('cue'); cues.setTip(0.2, -0.3); cues.V = 2.345; cues.touch(); });
      await page.waitForFunction(() => !cues.running && !cues.blend); await page.waitForTimeout(600); const kept = await state(); expect(kept[2].pocket).toBe(2); expect(kept[3]).toBe(false); await open(); await standing(page); expect(await state()).toEqual(kept);
      await page.evaluate(() => cues.takeBack()); expect(await page.evaluate(() => cues.st.shots)).toBe(0);
      await page.evaluate(() => { cues.who = 'computer'; cues.st.turn = 1; cues.st.phase = 'play'; cues.st.inHand = null; cues.phase = 'x'; cues.keep(); }); await open(); await page.waitForFunction(() => cues.who === 'computer' && ['think', 'strike', 'play'].includes(cues.phase), null, { timeout: 20000 }); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'taking a stroke back restores the score, a reload goes on with the game, and the menu does not change it', init, url: '/games/cues/?game=carom&play=friend',
    async run({ page, expect, log }) {
      await ready(page); await page.evaluate(() => { const real = cues.st; cues.undo = { st: JSON.parse(JSON.stringify(cues.saved.st)), quat: cues.pose.quat.slice(), shot: { ...cues.shot }, V: 2 }; real.scores[0] = 3; real.innings[0] = 2; cues.takeBack(); }); expect(await page.evaluate(() => [cues.st.scores, cues.st.innings])).toEqual([[0, 0], [0, 0]]);
      await pull(page, 0.5); await page.waitForFunction(() => cues.phase === 'play'); await finish(page); await page.waitForFunction(() => cues.st.shots === 1 && cues.phase === 'aim'); const seed = await page.evaluate(() => cues.st.seed);
      await page.reload(); await ready(page); expect(await page.evaluate(() => [cues.st.seed, cues.st.shots])).toEqual([seed, 1]);
      await page.getByRole('button', { name: 'Menu' }).click(); await page.locator('dialog label', { hasText: 'Computer' }).click(); await page.getByRole('button', { name: 'Back to the table' }).click(); await expect(page.locator('.bar')).toContainText('Player 2'); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'snooker: the white stays where it was placed, and a free ball is not nominated when the aim is on a red', init, phone: true, url: '/games/cues/?game=snooker&play=friend',
    async run({ page, expect, log }) {
      await ready(page); const pos = () => page.evaluate(() => [cues.st.balls.x[0], cues.st.balls.y[0]].map(v => +v.toFixed(3)));
      await page.evaluate(async () => { const R = await import('/games/cues/rules.js'); R.place(cues.st, 0.6, 1.0); cues.keep(); }); await page.reload(); await ready(page); expect(await pos()).toEqual([0.6, 1]);
      await pull(page, 0.4); await page.waitForFunction(() => cues.phase === 'play'); await finish(page); await page.waitForFunction(() => cues.st.shots === 1 && cues.phase !== 'play'); await page.evaluate(() => cues.takeBack()); expect(await pos()).toEqual([0.6, 1]);
      await page.evaluate(() => { const s = cues.st, b = s.balls; for (let i = 2; i < 16; i++) b.st[i] = 3; Object.assign(s, { free: true, on: 'red', shots: 3, inHand: null }); [b.x[0], b.y[0], b.x[1], b.y[1]] = [1.2, 0.4, 1.8, 0.5]; cues.next(); cues.aimBall(21); cues.aimBall(1); });
      await page.waitForFunction(() => cues.pre?.ball === 1); await pull(page, 0.4); await page.waitForFunction(() => cues.phase === 'play'); await finish(page); await page.waitForFunction(() => cues.phase !== 'play'); expect(await page.evaluate(() => [cues.rec.call.ball ?? null, cues.ruling.foul && /hit the red/.test(cues.ruling.text)])).toEqual([null, false]); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'the table keeps its side while the computer plays, whichever way it shoots, and no sound rings', init, phone: true, url: '/games/cues/?game=eight&play=computer',
    async run({ page, expect, log }) {
      await ready(page); await pull(page, 0.5); await page.waitForFunction(() => cues.phase === 'play'); await finish(page); await page.waitForFunction(() => cues.st.shots === 1 && cues.phase !== 'play');
      for (const aim of [0.3, 3.0, -2.5]) {
        await page.evaluate((aim) => { Object.assign(cues.st, { turn: 1, choice: null, inHand: null, over: null }); cues.next(); clearTimeout(cues.wait); cues.job++; cues.blend = null; cues.shot.aim = aim; cues.touch(); }, aim); const side = () => page.evaluate(() => cues.cam.eye[0] < cues.T.L / 2);
        await page.waitForTimeout(100); expect(await side()).toBe(true); await page.evaluate((aim) => { const n = cues.st.shots; cues.shot.aim = aim; cues.show = { t: -9, from: aim, by: 0, shot: { aim, V: 1, side: 0, vert: 0, elev: 0.03 } }; cues.setPhase('show'); return n; }, aim); await page.waitForFunction(() => cues.phase === 'play'); await page.waitForTimeout(150); expect(await side()).toBe(true); await finish(page); await page.waitForFunction(() => cues.phase !== 'play');
      }
      const ms = await page.evaluate(async () => { const { knock } = await import('/games/cues/sound.js'); return ['ball', 'cue'].map(k => { const d = knock(k, 48000), all = d.reduce((a, v) => a + v * v, 0); let left = all, i = 0; while (left > all / 100) left -= d[i] ** 2, i++; return i / 48; }); });
      expect(ms[0]).toBeLessThan(10); expect(ms[1]).toBeLessThan(20); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'a stroke too soft to reach the called ball still shows that ball in the contact loupe, not one beside the path', init, phone: true, url: '/games/cues/?game=snooker&play=solo',
    async run({ page, expect, log, shoot }) {
      await ready(page); await page.evaluate(() => {
        const s = cues.st, b = s.balls, put = (i, x, y) => { b.x[i] = x; b.y[i] = y; b.st[i] = 0; }; b.st.fill(3); put(0, 1.2, 0.75); put(19, 3.2, 0.35); put(20, 3.1, 0.9); put(21, 2.7, 0.335); s.on = 19; s.shots = 40; s.phase = 'play'; s.inHand = null;
        cues.next(); cues.setView('cue'); cues.blend = null; cues.aimBall(19); cues.V = 0.6; const [x, y] = [b.x[19], b.y[19]], d = (k) => Math.hypot(cues.T.drops[k][0] - x, cues.T.drops[k][1] - y); cues.callPocket([0, 1, 2, 3, 4, 5].reduce((a, k) => (d(k) < d(a) ? k : a), 0));
      });
      const idle = () => page.waitForFunction(() => !cues.running && !cues.stale), at = (i) => page.evaluate((i) => { const b = cues.st.balls, q = cues.hit.place([b.x[i], b.y[i], cues.T.R]), c = cues.hitCanvas; return [q[0] / c.clientWidth, q[1] / c.clientHeight]; }, i);
      await idle(); await page.evaluate(() => cues.slip(0.02)); await idle(); await expect(page.locator('.cap.hit')).toContainText(/Stops \d+ c?m+ short/); const [x, y] = await at(19); expect(Math.abs(x - 0.5) + Math.abs(y - 0.5)).toBeLessThan(0.02); const ring = () => page.evaluate(() => +cues.hitSvg.querySelector('.ghost').getAttribute('cx')), soft = await ring(); if (shoot) await shoot();
      await page.evaluate(() => { cues.V = 3; cues.stale = true; cues.touch(); }); await idle(); await expect(page.locator('.cap.hit')).toContainText('cut'); expect(Math.abs(await ring() - soft)).toBeLessThan(1); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'the guide and the overhead loupe can be switched from the table, and off means no help at all', init, phone: true, url: '/games/cues/?game=eight&play=solo',
    async run({ page, expect, log }) {
      await ready(page); await page.evaluate(() => { const s = cues.st, b = s.balls; s.phase = 'play'; s.inHand = null; for (let i = 2; i < 16; i++) b.st[i] = 3; [b.x[0], b.y[0], b.x[1], b.y[1]] = [0.9, 0.6, 1.5, 0.75]; cues.next(); cues.setView('cue'); cues.blend = null; cues.aimBall(1); });
      const idle = () => page.waitForFunction(() => !cues.running && !cues.stale); await idle(); await page.evaluate(() => cues.slip(0.02)); const seen = () => page.evaluate(() => { const s = cues.st.balls, c = cues.overCanvas, q = cues.over.place([s.x[1], s.y[1], 0]), d = cues.area; return { lines: cues.scene.lines.length, rings: cues.spots.length, in: Math.hypot(q[0] / c.clientWidth - 0.5, q[1] / c.clientHeight - 0.5), below: q[1] > c.clientHeight / 2, far: d.r }; });
      await idle(); const plain = await seen(); expect(plain.rings).toBe(0); await page.evaluate(() => cues.change({ marks: true })); await idle(); const long = await seen(); expect(long.rings).toBeGreaterThan(0);   // where to hit the ball is shown only when asked for
      expect(long.in).toBeLessThan(0.5); expect(long.below).toBe(true); expect(long.far).toBeLessThan(1.4); await expect(page.locator('.cap.hit')).toContainText('cut');
      const guide = page.locator('.opts button', { hasText: 'Guide' }), above = page.locator('.opts button', { hasText: 'Overhead' }); await guide.click(); await expect(guide).toContainText('Short'); await idle(); const short = await seen(); expect(short.lines).toBeLessThan(long.lines);
      await guide.click(); await expect(guide).toContainText('Off'); await idle(); const off = await seen(); expect([off.lines, off.rings]).toEqual([0, 0]); await expect(page.locator('.cap.hit')).not.toContainText('cut'); await page.reload(); await ready(page); expect(await page.evaluate(() => cues.set.guide)).toBe('off');
      await expect(page.locator('.above')).not.toHaveClass(/away/); await above.click(); await expect(page.locator('.above')).toHaveClass(/away/); await above.click(); await expect(page.locator('.above')).not.toHaveClass(/away/);
      const aim = () => page.evaluate(() => cues.shot.aim), a = await aim(), box = await page.locator('.loupe.over').boundingBox(); await page.mouse.move(box.x + 60, box.y + 60); await page.mouse.down(); await page.mouse.move(box.x + 90, box.y + 60, { steps: 4 }); await page.mouse.up(); expect(Math.abs(await aim() - a)).toBeGreaterThan(1e-4);
      await page.getByRole('button', { name: 'Menu' }).click(); const marks = page.locator('fieldset', { hasText: 'Show where to hit' }); await expect(marks).toHaveCount(0); await page.locator('dialog label', { hasText: 'Short' }).click(); await expect(marks).toContainText('turn green'); await marks.locator('label', { hasText: 'No' }).click(); expect(await page.evaluate(() => [cues.set.marks, JSON.parse(localStorage.getItem('cues-v1')).set.marks])).toEqual([false, false]); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'a drag to the right turns the aim to the right, behind the cue, and standing up the aim goes from the white to the finger', init, phone: true, url: '/games/cues/?game=eight&play=solo',
    async run({ page, log, expect }) {
      await ready(page); const turn = async (x, y) => { const aim = () => page.evaluate(() => cues.shot.aim), a = await aim(); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 30, y, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(100); return Math.sin(await aim() - a); };
      expect(await turn(60, 330)).toBeLessThan(-0.001); await page.evaluate(() => { const s = cues.st; s.inHand = null; cues.setView('stand'); cues.blend = null; cues.touch(); }); await page.waitForFunction(() => !cues.running);
      const at = await page.evaluate(() => { const s = cues.st.balls, r = cues.canvas.getBoundingClientRect(), q = cues.main.place([s.x[0], s.y[0], cues.T.R]); return [q[0] + r.left, q[1] + r.top]; }), to = [at[0] + 90, at[1] - 120];
      await page.mouse.move(...at); await page.mouse.down(); await page.mouse.move(...to, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(100);
      expect(await page.evaluate(([x, y]) => { const r = cues.canvas.getBoundingClientRect(), p = cues.main.pick(x - r.left, y - r.top, cues.T.R), s = cues.st.balls, d = Math.atan2(p[1] - s.y[0], p[0] - s.x[0]) - cues.shot.aim; return Math.abs(d); }, to)).toBeLessThan(0.01); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'the white in hand: picked up behind the cue, the view goes overhead and holds still, and letting go gets back down', init, phone: true, url: '/games/cues/?game=eight&play=solo',
    async run({ page, log, expect }) {
      await ready(page); await page.waitForFunction(() => !cues.running); const at = await page.evaluate(() => { const s = cues.st.balls, r = cues.canvas.getBoundingClientRect(), q = cues.main.place([s.x[0], s.y[0], cues.T.R]); return [q[0] + r.left, q[1] + r.top]; }), ball = () => page.evaluate(() => [cues.st.balls.x[0], cues.st.balls.y[0]]);
      await page.mouse.move(...at); await page.mouse.down(); await page.mouse.move(at[0], at[1] + 10); await page.waitForFunction(() => cues.placing && !cues.blend); expect(await page.evaluate(() => cues.cam.eye[2] > 2)).toBe(true);
      const from = await ball(), ys = []; for (let k = 1; k <= 8; k++) { await page.mouse.move(at[0] - 5 * k, at[1] + 10); ys.push((await ball())[1] - from[1]); } const step = ys[0]; expect(step).toBeGreaterThan(0.015); expect(step).toBeLessThan(0.05); ys.forEach((y, k) => expect(y).toBeCloseTo(step * (k + 1), 4));   // the same way for the same finger travel
      await page.mouse.move(at[0], at[1] + 10); const back = await ball(); expect(Math.hypot(back[0] - from[0], back[1] - from[1])).toBeLessThan(1e-6); await page.mouse.move(at[0] - 40, at[1] + 10); await page.mouse.up(); await page.waitForFunction(() => !cues.blend && !cues.running);
      expect(await page.evaluate(() => [cues.stand, cues.pre.ball > 0, Math.abs(cues.pre.off) < 0.01, cues.cam.eye[2] < 1])).toEqual([false, true, true, true]); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'a turn starts standing; a ball and a pocket are called by tapping, and with every shot called the call goes with the stroke', init, phone: true, url: '/games/cues/?game=eight&play=friend',
    async run({ page, log, expect }) {
      await page.evaluate(() => { const k = 'cues-v1', o = JSON.parse(localStorage.getItem(k) ?? '{}'); o.set = { ...o.set, calls: true }; delete o.game; localStorage.setItem(k, JSON.stringify(o)); }); await page.reload(); await standing(page);
      await page.evaluate(() => { const s = cues.st, b = s.balls; s.phase = 'play'; s.inHand = null; for (let i = 3; i < 16; i++) b.st[i] = 3; [b.x[0], b.y[0], b.x[1], b.y[1], b.x[2], b.y[2]] = [0.9, 0.6, 1.5, 0.75, 1.7, 0.4]; cues.next(); cues.blend = null; }); await page.waitForFunction(() => !cues.running);
      const spot = (what, k) => page.evaluate(([what, k]) => { const s = cues.st.balls, r = cues.canvas.getBoundingClientRect(), q = cues.main.place(what === 'ball' ? [s.x[k], s.y[k], cues.T.R] : [cues.holes[k][0], cues.holes[k][1], 0]); return [q[0] + r.left, q[1] + r.top]; }, [what, k]), call = () => page.evaluate(() => [cues.call.ball ?? null, cues.call.pocket ?? null]);
      await page.mouse.click(...await spot('ball', 2)); await page.waitForTimeout(100); await page.mouse.click(...await spot('pocket', 3)); await page.waitForTimeout(100); expect(await call()).toEqual([2, 3]); await expect(page.locator('.now')).toContainText('2 in the ringed pocket');
      await page.mouse.click(...await spot('pocket', 3)); await page.waitForTimeout(100); expect(await call()).toEqual([2, null]); await page.mouse.click(...await spot('pocket', 5)); await page.waitForTimeout(100); expect(await call()).toEqual([2, 5]);
      await page.getByRole('button', { name: 'Get down to shoot' }).click(); await page.waitForFunction(() => !cues.stand && !cues.blend && !cues.running); await pull(page, 0.4); await page.waitForFunction(() => cues.phase === 'play'); expect(await page.evaluate(() => [cues.rec.call.ball, cues.rec.call.pocket])).toEqual([2, 5]);
      await finish(page); await page.waitForFunction(() => cues.phase === 'aim'); expect(await page.evaluate(() => [cues.stand, cues.call.pocket ?? null])).toEqual([true, null]); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'a stroke plays to its end with sound on, and goes on after a frame, a sound or a frame request that fails', init, url: '/games/cues/?game=snooker&play=friend',
    async run({ page, log, expect }) {
      await ready(page); await page.keyboard.press('Shift'); const play = (fault) => page.evaluate(async (fault) => {
        const R = await import('/games/cues/rules.js'), st = R.create('snooker', {}, 53); cues.st = st; R.place(st, 0.737, 0.833); cues.next(); cues.stand = false; await cues.sound.ac.resume(); Object.assign(cues.shot, { side: 0.49, vert: -0.1, elev: 0.037253707189944585, aim: -0.05866929553900273 }); cues.speed = () => 2.5290642501390175; cues.pull = 0.5; cues.release();
        const wait = (f) => new Promise((ok, no) => { const t0 = performance.now(), go = () => (f() ? ok() : performance.now() - t0 > 9000 ? no(new Error('stuck at ' + cues.clock)) : setTimeout(go, 10)); go(); }); await wait(() => cues.phase === 'play'); cues.rec.out.events.filter(e => e.hit)[3].v = -1e-6;
        if (fault === 'frame') { const d = cues.main.draw; let n = 0; cues.main.draw = function (...a) { if (++n === 3) throw new Error('on purpose'); return d.apply(this, a); }; } if (fault === 'sound') { const v = cues.sound.voices; cues.sound.voices = null; setTimeout(() => { cues.sound.voices = v; }, 1500); }
        if (fault === 'request') { cancelAnimationFrame(cues.raf); await new Promise(r => setTimeout(r, 1200)); cues.hurry(); } cues.rate = 6; await wait(() => cues.phase !== 'play'); return [st.shots, cues.running]; }, fault);
      for (const f of ['none', 'sound', 'request', 'frame']) expect((await play(f))[0]).toBe(1); expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cues-fault')).message)).toBe('on purpose'); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'after a pot the camera turns with the ball to its pocket, then shows the whole table from that side; a drag lets go of the ball', init, url: '/games/cues/?game=eight&play=solo',
    async run({ page, expect, log }) {
      await ready(page); const shoot = () => page.evaluate(async () => {
        const { solveContact } = await import('/games/cues/ai.js'), { record } = await import('/games/cues/stroke.js'), st = cues.st, s = st.balls, { L, W } = cues.T; for (let i = 1; i < s.n; i++) { s.x[i] = 0.1 + 0.07 * i; s.y[i] = 0.1; s.st[i] = s.st[0]; } s.x[3] = L * 0.72; s.y[3] = W * 0.62; s.x[0] = L * 0.45; s.y[0] = W * 0.62; st.phase = 'play'; st.shots = 3; st.inHand = null; st.choice = null; cues.next(); cues.setView('cue'); cues.blend = null;
        const good = []; for (let d = -0.05; d < 0.05; d += 0.0005) { const r = record(cues.E, s, { ...cues.shot, aim: d, V: 2, elev: cues.E.minElev(s, d, 0, 0) }, 0, cues.pose), e = r.ends.find(e => e.i === 3); if (e && cues.holes[e.k][0] > L * 0.9) good.push([d, e.k]); }
        const [aim, k] = good[0]; cues.shot.aim = aim; cues.turned = false; cues.call = { ball: 3, pocket: k }; cues.speed = () => 2; cues.pull = 0.5; cues.touch(); await new Promise(r => requestAnimationFrame(r)); cues.release(); return [aim, k];
      });
      const [aim, k] = await shoot(), r = await page.evaluate(async ([aim, k]) => {
        const f = cues.follow, out = { i: f.i, k: f.k, seen: 0, n: 0, turned: 0, kept: 0 }, [hx, hy] = cues.holes[k], w = cues.canvas.clientWidth, h = cues.canvas.clientHeight; let end = null;
        while (['strike', 'play'].includes(cues.phase)) { await new Promise(r => requestAnimationFrame(r)); const c = cues.cam, at = Math.atan2(c.at[1] - c.eye[1], c.at[0] - c.eye[0]); if (cues.follow?.on) { const p = cues.pose.pos; if (p[15]) { const q = cues.main.place([p[12], p[13], p[14]]); out.n++; out.seen += !!q && q[0] > 0 && q[0] < w && q[1] > 0 && q[1] < h; } out.turned = Math.max(out.turned, Math.abs(at - aim)); if (!cues.blend) { const q = cues.main.place([hx, hy, 0]); out.kept = q[0] > 0 && q[0] < w && q[1] > 0 && q[1] < h; } } else if (f.on) end = 1; } out.end = end; return out;
      }, [aim, k]);
      expect([r.i, r.k, r.kept, r.end]).toEqual([3, k, true, 1]); expect(r.n).toBeGreaterThan(2); expect(r.seen).toBe(r.n); expect(r.turned).toBeGreaterThan(0.25);
      await shoot(); await page.waitForFunction(() => cues.follow?.on); await page.mouse.move(150, 300); await page.mouse.down(); await page.mouse.move(200, 300, { steps: 4 }); await page.mouse.up(); expect(await page.evaluate(() => [cues.follow, cues.orbit.az !== null])).toEqual([null, true]); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'after a miss the camera goes with the ball until it stops, and the ball never leaves the picture', init, phone: true, url: '/games/cues/?game=eight&play=solo',
    async run({ page, expect, log }) {
      await ready(page); const r = await page.evaluate(async () => {
        const st = cues.st, s = st.balls, { L, W } = cues.T, frame = () => new Promise(r => requestAnimationFrame(r)); for (let i = 1; i < s.n; i++) { s.x[i] = 0.1 + 0.07 * i; s.y[i] = 0.1; s.st[i] = 0; } s.x[3] = L * 0.72; s.y[3] = W * 0.62; s.x[0] = L * 0.45; s.y[0] = W * 0.62; st.phase = 'play'; st.shots = 3; st.inHand = null; st.choice = null; cues.next(); cues.setView('cue'); cues.blend = null;
        const { record } = await import('/games/cues/stroke.js'), miss = (d) => !record(cues.E, s, { ...cues.shot, aim: d, V: 4, elev: cues.E.minElev(s, d, 0, 0) }, 0, cues.pose).ends.some(e => e.i === 3); let aim = -0.05; while (!miss(aim)) aim += 0.0005;
        cues.shot.aim = aim; cues.turned = false; cues.call = { ball: 3, pocket: 5 }; cues.speed = () => 4; cues.pull = 0.5; cues.touch(); await frame(); cues.release(); const f = cues.follow, w = cues.canvas.clientWidth, h = cues.canvas.clientHeight, out = { i: f.i, k: f.k, n: 0, seen: 0, after: 0, end: f.end, far: 0 }, p = cues.pose.pos, x0 = p[12];
        while (['strike', 'play'].includes(cues.phase) && cues.clock < f.end) { await frame(); if (!cues.follow?.on) continue; const q = cues.main.place([p[12], p[13], p[14]]); out.n++; out.after += cues.clock > f.t1; out.seen += !!q && q[0] > 0 && q[0] < w && q[1] > 0 && q[1] < h; out.far = Math.max(out.far, Math.abs(p[12] - x0)); } return out;
      });
      expect([r.i, r.k]).toEqual([3, undefined]); expect(r.end).toBeGreaterThan(2); expect(r.far).toBeGreaterThan(0.4); expect(r.after).toBeGreaterThan(20); expect(r.seen).toBe(r.n); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'a tap makes the overhead loupe large, two fingers or the wheel zoom it, and a tap makes it small again', init, phone: true, url: '/games/cues/?game=eight&play=solo',
    async run({ page, expect, log }) {
      await ready(page); await page.evaluate(() => { const s = cues.st, b = s.balls; s.phase = 'play'; s.inHand = null; for (let i = 2; i < 16; i++) b.st[i] = 3; [b.x[0], b.y[0], b.x[1], b.y[1]] = [0.9, 0.6, 1.5, 0.75]; cues.next(); cues.setView('cue'); cues.blend = null; cues.aimBall(1); });
      const over = page.locator('.loupe.over'), idle = () => page.waitForFunction(() => !cues.running && !cues.stale), width = async () => (await over.boundingBox()).width, aim = () => page.evaluate(() => cues.shot.aim), at = () => page.evaluate(() => { const b = cues.st.balls, q = cues.over.place([b.x[1], b.y[1], 0]); return [q[0], q[1]]; }); await idle();
      const middle = async () => { const b = await over.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; }, small = await width(), a = await aim(), call = await page.evaluate(() => JSON.stringify(cues.call)); await page.mouse.click(...await middle()); await page.waitForFunction(() => cues.lens); await idle(); expect(await width()).toBeGreaterThan(small * 1.5);
      const big = await over.boundingBox(), tips = await page.locator('.loupe.tipl').boundingBox(); expect(big.x).toBeGreaterThanOrEqual(0); expect(big.x + big.width).toBeLessThanOrEqual(page.viewportSize().width); expect(big.y + big.height).toBeLessThanOrEqual(tips.y + 1);
      const p = await at(); await page.evaluate(([x, y]) => {                // the fingers start either side of the ball and part: it stays between them
        const el = document.querySelector('.loupe.over'), r = el.getBoundingClientRect(), go = (type, id, dx) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: r.left + x + dx, clientY: r.top + y, bubbles: true, cancelable: true })); el.setPointerCapture = () => {};
        go('pointerdown', 11, -20); go('pointerdown', 12, 20); for (let k = 1; k <= 5; k++) { go('pointermove', 11, -20 - 4 * k); go('pointermove', 12, 20 + 4 * k); } go('pointerup', 12, 40); go('pointermove', 11, 30); go('pointerup', 11, 30);
      }, p); await idle(); const q = await at(); expect(Math.hypot(q[0] - p[0], q[1] - p[1])).toBeLessThan(2); expect(await page.evaluate(() => cues.lens?.z)).toBeCloseTo(0.5, 2); expect(await aim()).toBe(a);
      await page.mouse.move(...await middle()); await page.mouse.wheel(0, 400); await page.waitForFunction(() => cues.lens.z > 0.6); await page.keyboard.press('+'); await idle(); expect(errors(log)).toEqual([]);
      await page.mouse.click(...await middle()); await page.waitForFunction(() => !cues.lens); await idle(); expect(await width()).toBeCloseTo(small, 0); expect(await aim()).toBe(a); expect(await page.evaluate(() => JSON.stringify(cues.call))).toBe(call);
      await over.focus(); await page.keyboard.press('Enter'); await page.waitForFunction(() => cues.lens); await page.keyboard.press('Escape'); await page.waitForFunction(() => !cues.lens); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'after a stroke the camera stays down for the contact and then rises slowly; nothing piles up over ten strokes', init: init + `
      window.made = 0; for (const k of ['createBiquadFilter', 'createGain']) { const f = BaseAudioContext.prototype[k]; BaseAudioContext.prototype[k] = function () { made++; return f.call(this); }; }`, url: '/games/cues/?game=eight&play=solo',
    async run({ page, expect, log }) {
      await ready(page); await page.keyboard.press('Shift'); const path = await page.evaluate(async () => {
        const frame = () => new Promise(r => requestAnimationFrame(r)), out = []; await cues.sound.ac.resume(); for (let t0 = performance.now(), l = t0, slow = false; performance.now() - t0 < 4000 && !(slow && performance.now() - l < 50);) { cues.touch(); await frame(); slow ||= performance.now() - l > 500; l = performance.now(); }   // software graphics freeze once, for seconds, soon after the browser starts
        cues.pull = 0.9; cues.release(); while (cues.phase !== 'play') await frame(); for (let t0 = performance.now(), t; (t = (performance.now() - t0) / 1000) < 5 && cues.phase === 'play';) { out.push([t, cues.clock - cues.rec.out.tFirst, ...cues.cam.eye]); await frame(); } return out;
      });
      const touch = path.find(p => p[1] >= 0), up = (p) => p[4]; expect(up(touch)).toBeLessThan(up(path[0]) + 0.05); expect(up(path.at(-1))).toBeGreaterThan(up(path[0]) + 1.5);
      const moving = path.filter(p => up(p) > up(path[0]) + 0.02 && up(p) < up(path.at(-1)) - 0.02); expect(moving.at(-1)[0] - moving[0][0]).toBeGreaterThan(1.6);
      const made = await page.evaluate(async () => { const frame = () => new Promise(r => requestAnimationFrame(r)), n = made; for (let k = 0; k < 10; k++) { cues.pull = 0.6; if (cues.phase === 'aim') cues.release(); while (cues.phase !== 'play') await frame(); await frame(); for (const e of cues.rec.out.events) cues.sound.event(e, cues.T); cues.clock = 1e3; while (cues.phase === 'play') await frame(); if (cues.phase === 'over') await cues.start(); while (cues.phase !== 'aim') await frame(); } return made - n; });
      expect(made).toBe(0); expect(errors(log)).toEqual([]);
    },
  }, {
    name: 'every script of the game is kept for offline play',
    async run({ expect, SITE }) {
      const fs = require('fs'), dir = SITE + '/games/cues/', list = fs.readFileSync(dir + 'sw.js', 'utf8').match(/const FILES = \[([^\]]+)\]/)[1].match(/'[^']+'/g).map(s => s.slice(1, -1));
      const js = (d) => fs.readdirSync(dir + d).filter(f => f.endsWith('.js') && f !== 'sw.js').map(f => d + f); expect([...js(''), ...js('vendor/')].filter(f => !list.includes(f))).toEqual([]); expect(list.filter(f => !fs.existsSync(dir + f))).toEqual([]);
    },
  }],
};
