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
  }],
};
