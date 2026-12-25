module.exports = {
  page: '/fun-and-games/car-dashboard-demo.html',
  checks: [{
    name: 'the simulated drive reaches the highway and its trip distance is the speed added up', phone: true, timeout: 30000,
    async run({ page, expect }) {
      const r = await page.evaluate(() => {
        state.running = false; const sim = dt => { state.running = true; updateSimulation(dt); state.running = false; };
        state.simTime = 0; state.tripDistance = 0; state.maxSpeed = 0; state.movingTime = 0; let miles = 0;
        for (let i = 0; i < 1200; i++) { sim(50); miles += state.speed * 50 / 3600000; }
        updateDisplay();
        return { miles, trip: +document.getElementById('trip-display').textContent, max: +document.getElementById('max-speed-display').textContent, elapsed: document.getElementById('elapsed-display').textContent };
      });
      expect(r.elapsed).toBe('1:00'); expect(r.max).toBeGreaterThan(69); expect(Math.abs(r.trip - r.miles)).toBeLessThan(0.06);
    },
  }, {
    name: 'the compass arrow takes the short way past north', phone: true,
    async run({ page, expect, sleep }) {
      const seen = await page.evaluate(async () => {
        state.running = false; const el = document.getElementById('compass-arrow'), a = [];
        state.heading = 2; updateDisplay(); await new Promise(r => setTimeout(r, 600));
        state.heading = 358; const t0 = performance.now();
        while (performance.now() - t0 < 500) { await new Promise(requestAnimationFrame); const m = new DOMMatrix(getComputedStyle(el).transform); a.push(Math.atan2(m.b, m.a) * 180 / Math.PI); }
        return a;
      });
      expect(Math.max(...seen.map(Math.abs))).toBeLessThan(10);
      expect(seen.at(-1)).toBeCloseTo(-2, 0);
    },
  }],
};
