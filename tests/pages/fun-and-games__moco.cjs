// The blocks of houses come from a public bucket, so the full scene needs the network; software rendering is slow, so this checks the way in.
module.exports = {
  page: '/fun-and-games/moco/',
  checks: [{
    name: 'reads a GPX ride, keeps its name as text, and puts it where it belongs',
    url: '/fun-and-games/moco/README.md',
    async run({ page, expect }) {
      const r = await page.evaluate(async () => {
        const { parse, project, Route } = await import('/fun-and-games/moco/js/rides.js');
        const gpx = '<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Blåbær &lt;b&gt; 🦄</name><trkseg><trkpt lat="38.98" lon="-77.09"><ele>100</ele></trkpt><trkpt lat="38.99" lon="-77.10"><ele>110</ele></trkpt><trkpt lat="39.00" lon="-77.12"><ele>90</ele></trkpt></trkseg></trk></gpx>';
        const q = parse(gpx); let bad = ''; try { parse('<gpx><trk>'); } catch (e) { bad = e.message; }
        return { name: q.name, n: q.points.length, km: new Route(q).L / 1000, at: project(38.98, -77.09).map(Math.round), bad };
      });
      expect(r).toEqual({ name: 'Blåbær <b> 🦄', n: 3, km: expect.closeTo(3.465, 2), at: [13964, -8365], bad: 'This file is damaged: it is not valid XML.' });
    },
  }, {
    // Headless frames are slow, so the frame rate is given: a speed gained in one short frame was once rounded down to nothing.
    name: 'the companions set off with the bike at every frame rate, and stop with it',
    url: '/fun-and-games/moco/README.md',
    async run({ page, expect }) {
      const r = await page.evaluate(async () => {
        const { Peloton } = await import('/fun-and-games/moco/js/peloton.js'), out = {};
        for (const fps of [30, 60, 120, 240]) {
          const dt = 1 / fps, route = { L: 5000, V: null, pose: (s) => [s, 0, 1, 0], at: () => 14 }, fig = { show() {}, sent() {}, draw() {} };
          const bike = { route, s: 100, v: 0, w: 0, off: 1.4, edge: 1.4, wide: 6, mid: 0, h: 0, z: 0, level: () => 0, lane() {} };
          const pack = Object.assign(Object.create(Peloton.prototype), { bike, bunch: fig, hulk: fig, list: Array.from({ length: 6 }, (_, i) => ({ i, pose: { crank: 0, roll: 0, turn: 0, tuck: 0, foot: 1 }, beat: 1 })) });
          const go = (secs, to) => { for (let i = 0; i < secs * fps; i++) { bike.v += Math.max(-4 * dt, Math.min(dt, to - bike.v)); bike.s += bike.v * dt; pack.update(dt); } };
          pack.start(); go(30, 8); const far = Math.max(...pack.list.map((q) => Math.abs(q.s - bike.s))); go(15, 0);
          out[fps] = { near: far < 30, still: pack.list.every((q) => q.v === 0) };
        }
        return out;
      });
      const ok = { near: true, still: true };
      expect(r).toEqual({ 30: ok, 60: ok, 120: ok, 240: ok });
    },
  }],
};
