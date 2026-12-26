// The cars and buses of fleet.js as the pages draw them.
import { Fleet } from "./fleet.js";
export class Cars {
  // cars, buses: instanced meshes; place: writes one instance; streets, height: see Fleet.aside
  constructor({ place, cars, buses, small, streets, height }) {
    Object.assign(this, { place, cars, buses, bus: buses, sets: {} }); this.max = cars.instanceMatrix.count; this.fleet = new Fleet(null, { reach: small ? 600 : 1000, max: this.max, big: .11, buses: buses.instanceMatrix.count }); Object.assign(this.fleet, { streets, height }); this.count(this.cars, 0); this.count(this.bus, 0);
  }
  count(m, n) { m.count = n; if (m.twin) m.twin.count = n; m.visible = n > 0; if (m.twin) m.twin.visible = n > 0; m.instanceMatrix.needsUpdate = true; }
  // The roads there are now, by name: { region: [...], town: null }. `max` limits the cars, `body` is another mesh for the buses.
  roads(sets, max = this.max, body = this.buses) {
    const F = this.fleet; for (const n in sets) if ((this.sets[n] || null) !== (sets[n] || null)) { this.sets[n] = sets[n]; if (sets[n]) F.join(n, sets[n]); else F.leave(n); } F.max = Math.min(this.max, max); if (body !== this.bus) { this.count(this.bus, 0); this.bus = body; }
  }
  // Every car keeps its place in the list, and with it its colour. Places nobody has are drawn as nothing.
  update(t, eye, riders, blocks) {
    const F = this.fleet; if (eye.z > F.reach * 1.3 + 150 || !F.roads.length && !F.cars.length) { this.count(this.cars, 0); this.count(this.bus, 0); return; } let i = 0, j = 0; this.cars.instanceMatrix.array.fill(0); this.bus.instanceMatrix.array.fill(0);
    for (const c of F.update(t, eye, riders, blocks)) { const s = F.size(c, eye); if (c.big) j = Math.max(j, c.id + 1); else i = Math.max(i, c.id + 1); if (s > 0) this.place(c.big ? this.bus : this.cars, c.id, c.x, c.y, c.z, c.a, s, c.p); } this.count(this.cars, i); this.count(this.bus, j);
  }
}
