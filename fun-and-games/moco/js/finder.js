// The map dialog: a search box, its answers, the map itself, and three ways to go to the place that was picked. Also the label that floats over that place in the scene.
import { useEffect, useRef, useMemo } from "preact/hooks";
import { signal } from "@preact/signals";
import { html } from "htm/preact";
import { Chart } from "./map.js";
import { state, small, Ico } from "./ui.js";
const HEAD = 180 / Math.PI, me = () => { const n = state.nav, p = n.cam.position; return { x: p.x, y: p.y, h: (n.heading || 0) / HEAD }; };
export const openFinder = () => { if (!state.ready.value) return; state.seek(); state.finder.value = true; };
export const Finder = () => {
  const s = state, d = useRef(), box = useRef(), cv = useRef(), chart = useRef(), go = useRef(), sent = useRef(false), L = s.look.value, R = s.region3d, text = useMemo(() => signal(""), []), hits = useMemo(() => signal([]), []), pick = useMemo(() => signal(0), []), pin = useMemo(() => signal(null), []);
  useEffect(() => {
    d.current.showModal(); const c = chart.current = new Chart(cv.current, { me, sat: () => s.sat.value, streets: () => s.streets.value, look: () => s.look.value, cells: R.index, places: R.places, tap: (x, y) => { hits.value = []; text.value = ""; pin.value = s.look.value?.what(x, y) || { name: "This spot", sub: "", x, y }; c.mark(pin.value); } }); if (!small) box.current.focus(); return () => c.stop();
  }, []);
  useEffect(() => { chart.current?.paint(); if (L && text.value) find(); }, [L, s.streets.value, s.sat.value]);
  useEffect(() => { if (sent.current) go.current.querySelector(".main")?.focus({ preventScroll: true }); sent.current = false; }, [pin.value]);     // after an answer was taken, Enter goes there
  const find = () => { const m = me(); hits.value = L ? L.search(text.value, [m.x, m.y]) : []; pick.value = 0; }, type = (e) => { text.value = e.target.value; find(); };
  const take = (q) => { if (!q) return; pin.value = q; hits.value = []; text.value = q.name; chart.current.show(q); sent.current = true; };
  const keys = (e) => { const n = hits.value.length; if (e.key === "ArrowDown" && n) pick.value = (pick.value + 1) % n; else if (e.key === "ArrowUp" && n) pick.value = (pick.value + n - 1) % n; else if (e.key === "Escape" && (n || text.value)) { text.value = ""; hits.value = []; } else return; e.preventDefault(); };
  const shut = () => { s.finder.value = null; document.querySelector("canvas").focus({ preventScroll: true }); }, visit = (how) => { const q = pin.value; d.current.close(); s.visit(q, how); }, p = pin.value, H = hits.value, none = text.value.trim().length > 1 && !H.length && L && !(p && p.name === text.value), flat = p && !R.covers([p.x, p.y]);
  return html`<dialog class="finder" ref=${d} closedby="any" aria-label="Map" onClose=${shut}>
    <search><form onSubmit=${(e) => { e.preventDefault(); take(hits.value[pick.value]); }}><input ref=${box} type="search" role="combobox" aria-label="Find an address, a street, a crossing or a place" aria-expanded=${H.length > 0} aria-controls="hits" aria-autocomplete="list" aria-activedescendant=${H.length ? `hit${pick.value}` : null} placeholder="Address, street, crossing or place" enterkeyhint="search" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" value=${text.value} onInput=${type} onKeyDown=${keys} onFocus=${() => { if (text.value && !H.length && L) find(); }} /></form>
      <button class="shut" aria-label="Close the map" title="Close" onClick=${() => d.current.close()}><${Ico} n="close" /></button>
      <ul id="hits" role="listbox" aria-label="Answers" hidden=${!H.length}>${H.map((q, i) => html`<li id=${`hit${i}`} role="option" aria-selected=${i === pick.value} onPointerDown=${(e) => e.preventDefault()} onClick=${() => take(q)}><b>${q.name}</b><span>${q.sub}</span></li>`)}</ul>
      <p class="none" role="status">${none ? "Nothing by that name in the area. Try a street, or two streets with & between them, or tap the map." : !L ? s.lost.value ? "The search list did not load. You can still tap the map." : "Fetching streets and addresses…" : ""}</p></search>
    <canvas ref=${cv} tabindex="0" autofocus=${small} aria-label="Map of the area. Arrow keys move it, plus and minus zoom, Enter picks the middle."></canvas>
    <div class="zoom"><button aria-label="Zoom in" onClick=${() => chart.current.step(1)}>+</button><button aria-label="Zoom out" onClick=${() => chart.current.step(-1)}>−</button><button aria-label="Show where I am" title="Where I am" onClick=${() => { const m = me(); chart.current.glide({ x: m.x, y: m.y, k: Math.max(.3, chart.current.v.k) }); }}><${Ico} n="here" /></button></div>
    <div class="goto" ref=${go}>${p ? html`<p><b>${p.name}</b><span>${flat ? "Outside the detailed area, so only the shape of the land is there" : p.sub}</span></p><div><button class="main" onClick=${() => visit("fly")}><${Ico} n="fly" />Fly here</button>${!flat && html`<button onClick=${() => visit("walk")}><${Ico} n="walk" />Walk</button><button onClick=${() => visit("ride")}><${Ico} n="bike" />Ride</button>`}</div>` : html`<p><span>${small ? "Search, or tap a spot on the map." : "Search, or click a spot on the map."} The blue arrow is you.</span></p>`}<small>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>, <a href="https://overturemaps.org" target="_blank" rel="noopener">Overture Maps</a></small></div></dialog>`;
};
// A label over the place that was looked up, until it is dismissed.
export const Mark = () => {
  const m = state.mark.value, r = useRef(); useEffect(() => { if (!m) return; state.onframe = (see) => { const e = r.current; if (!e) return; const q = see(m.x, m.y); e.style.visibility = q ? "visible" : "hidden"; if (q) e.style.translate = `calc(${q[0].toFixed(1)}px - 50%) calc(${q[1].toFixed(1)}px - 100%)`; }; return () => { state.onframe = null; }; }, [m]);
  return m && html`<div class="mark" ref=${r} style=${{ visibility: "hidden" }}><span>${m.name}</span><button aria-label=${`Remove the label ${m.name}`} onClick=${() => { state.mark.value = null; }}><${Ico} n="close" /></button></div>`;
};
