import { h, render } from "preact";
import { useState, useEffect, useRef } from "preact/hooks";
import htm from "htm";
import { App, clothOf } from "./app.js";
import { GAMES } from "./rules.js";
const html = htm.bind(h), query = new URLSearchParams(location.search);

const ABOUT = {
  eight: ["8-ball", "Solids or stripes, then the 8"], nine: ["9-ball", "Lowest ball first, the 9 wins"], snooker: ["Snooker", "Red, colour, red, colour"], english: ["English billiards", "Pots, in-offs and cannons"], carom: ["Carom billiards", "No pockets: hit both balls"],
};
const RULES = {
  eight: ["Break the rack. The first ball potted after the break decides who has the solids (1–7) and who has the stripes (9–15).", "Pot all of yours, then the 8 in the pocket you call. The pocket with the gold ring is the one called; tap another to change it.", "Hit one of your own balls first, and after that something has to be potted or reach a cushion. A foul gives the other player the cue ball in hand.", "Potting the 8 early, in the wrong pocket, or with a foul loses the rack."],
  nine: ["Always hit the lowest-numbered ball first. Any ball that drops counts, and whoever pots the 9 wins, even early by way of another ball.", "On the shot after the break you may push out: play the cue ball anywhere, and the other player decides who shoots next.", "A foul gives ball in hand anywhere. Three fouls in a row lose the game."],
  snooker: ["Pot a red (1 point), then a colour, then a red again. Colours go back on their spots while reds are left: yellow 2, green 3, brown 4, blue 5, pink 6, black 7.", "After the last red, pot the colours in that order.", "When a colour is on, the one you aim at counts as nominated.", "A foul gives the other player at least 4 points. They can play on, make you play again, or after a miss have the balls put back. If a foul leaves them snookered they get a free ball."],
  english: ["Each player has their own cue ball, white or yellow, and there is one red.", "A cannon (hitting both other balls) scores 2. Potting the red scores 3, potting the other cue ball 2. Going in-off the red scores 3, off the other cue ball 2.", "After an in-off you play from the D, and may not play straight at a ball behind the baulk line."],
  carom: ["Your cue ball has to touch both other balls. That is one point, and you play again.", "In three-cushion it must also touch at least three cushions before it reaches the second ball. One-cushion needs one; straight rail needs none."],
};
const SWATCH = { green: "#1c8f50", blue: "#1b78b8", petrol: "#0f7f8a", red: "#a52330", grey: "#626c76" };

const Seg = ({ name, value, options, on, label }) => html`<fieldset class="seg" aria-label=${label}>${options.map(([v, t]) => html`<label key=${v}><input type="radio" name=${name} checked=${value === v} onChange=${() => on(v)} />${t}</label>`)}</fieldset>`;
const Dots = ({ game, list }) => html`<span class="balls" aria-label=${`Balls left: ${list.join(", ")}`}>${list.map(i => { const b = GAMES[game].balls[i]; return html`<em key=${i} class=${b.stripe ? "stripe" : ""} style=${{ "--c": b.css }}><span>${b.num}</span></em>`; })}</span>`;
const Icon = ({ d }) => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d=${d} /></svg>`;

function Bar({ s, app, menu }) {
  return html`<div class="bar">
    <button class="icon" aria-label="Menu" onClick=${menu}><${Icon} d="M4 7h16M4 12h16M4 17h16" /></button>
    ${[0, 1].map(p => html`<div key=${p} class=${`player ${s.turn === p && !s.over ? "on" : ""}`}>${["english", "carom"].includes(s.game) && !(p && s.who === "solo") && html`<u style=${{ "--c": GAMES[s.game].balls[p].css }}></u>`}<span>${s.names[p]}</span>${p && s.who === "solo" && s.strokes ? html`<b>${s.shots}</b>` : s.rows ? html`<${Dots} game=${s.game} list=${s.rows[p]} />` : ["eight", "nine"].includes(s.game) ? null : html`<b>${s.scores[p]}</b>`}</div>`)}
    <button class="icon" aria-label="Replay the last stroke in slow motion" disabled=${!s.canReplay} onClick=${() => app.replay()}><${Icon} d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5M10.5 9v6l5-3z" /></button>
    <div class="now" role="status">${s.common && html`<${Dots} game=${s.game} list=${s.common} />`}<span>${s.status}</span>${s.brk > 0 && html`<i>${s.game === "carom" ? "Run" : "Break"} ${s.brk}</i>`}${s.called && html`<i class="called">${s.called}</i>`}${s.hint && html`<i>Tap a pocket to call it</i>`}${s.inHand && html`<i>Drag the ${s.game === "english" && s.turn ? "yellow" : "white"} to place it</i>`}</div>
  </div>`;
}

// Drags on a loupe are relative, so the finger never has to cover the spot it is moving. With `pinch`, two fingers zoom;
// from then on nothing else happens until both are up.
function useDrag(ref, { held, move, tap, pinch }) {
  const fn = useRef({}); fn.current = { held, move, tap, pinch }; const [big, setBig] = useState(false);
  useEffect(() => {
    const el = ref.current; let d = null, two = null, last = 0; const span = () => ({ l: Math.max(20, Math.hypot(d.x - two.x, d.y - two.y)), x: (d.x + two.x) / 2, y: (d.y + two.y) / 2 });
    const down = (e) => { if (d) { if (fn.current.pinch && !two) { e.preventDefault(); el.setPointerCapture(e.pointerId); two = { id: e.pointerId, x: e.clientX, y: e.clientY }; d.moved = d.spent = true; } return; } e.preventDefault(); el.setPointerCapture(e.pointerId); const r = el.getBoundingClientRect(); d = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, u: (e.clientX - r.left) / r.width, v: (e.clientY - r.top) / r.height, w: el.offsetWidth, moved: false }; fn.current.held(true); setBig(true); };
    const go = (e) => {
      if (two && (e.pointerId === d.id || e.pointerId === two.id)) { const a = span(), p = e.pointerId === d.id ? d : two; p.x = e.clientX; p.y = e.clientY; const b = span(), r = el.getBoundingClientRect(); fn.current.pinch?.(b.l / a.l, (b.x - r.left) / r.width, (b.y - r.top) / r.height, (b.x - a.x) / r.width, (b.y - a.y) / r.height); return; }
      if (!d || e.pointerId !== d.id || d.spent) return; if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 4) return; d.moved = true; fn.current.move((e.clientX - d.x) / (d.w * 1.5), (e.clientY - d.y) / (d.w * 1.5)); d.x = e.clientX; d.y = e.clientY;
    };
    const up = (e) => { if (two && (e.pointerId === two.id || e.pointerId === d.id)) { if (e.pointerId === d.id) Object.assign(d, two); two = null; return; } if (!d || e.pointerId !== d.id) return; if (!d.moved && e.type === "pointerup") { fn.current.tap?.(d.u, d.v, e.timeStamp - last < 350); last = e.timeStamp; } d = null; fn.current.held(false); setBig(false); };
    el.addEventListener("pointerdown", down); el.addEventListener("pointermove", go); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up); return () => { el.removeEventListener("pointerdown", down); el.removeEventListener("pointermove", go); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); };
  }, []);
  return big ? " big" : "";
}

const HALF = 1.3;                                                        // the tip loupe shows this many ball radii either way
function Deck({ s, app, refs }) {
  const a = useRef(), b = useRef(), t = () => app.current.shot;
  const hold = (k) => (on) => { app.current.held = on ? k : null; }, bigA = useDrag(a, { held: hold("tip"), move: (dx, dy) => app.current.setTip(t().side + dx * 2 * HALF, t().vert - dy * 2 * HALF), tap: (u, v, twice) => (twice ? app.current.setTip(0, 0) : app.current.setTip((u * 2 - 1) * HALF, (1 - v * 2) * HALF)) });
  const bigB = useDrag(b, { held: hold("hit"), move: (dx) => app.current.hitWidth && app.current.slip(dx * 100 / app.current.hitWidth * 0.5) });
  const deg = Math.round((s.elev ?? 0) * 180 / Math.PI), forced = (s.elev ?? 0) > Math.max(0.07, (s.raised ?? 0) + 0.012);
  return html`<div class=${`deck ${s.phase === "aim" ? "" : "away"}`} inert=${s.phase !== "aim"}>
    <div ref=${a} class=${`loupe tipl${bigA}`} role="img" aria-label=${`The cue ball seen along the cue. ${s.tipText ?? ""}`}><canvas ref=${refs.tipCanvas}></canvas><svg ref=${refs.tipSvg} viewBox="0 0 100 100" aria-hidden="true"><line class="vert" y1="0" y2="100" /><line class="level" x1="0" x2="100" /><circle class="mis" /><circle class="tip" /><circle class="dot" r="1.6" /></svg></div>
    <div ref=${b} class=${`loupe hit${bigB}`} role="img" aria-label=${`The object ball seen along the white's path. ${s.hitText ?? ""}`}><canvas ref=${refs.hitCanvas}></canvas><svg ref=${refs.hitSvg} viewBox="0 0 100 100" aria-hidden="true"><line class="vert" /><circle class="ghost" />${[0, 1, 2, 3].map(k => html`<circle key=${k} class=${`pocket p${k}`} r="3.1" />`)}<circle class="dot" r="1.7" /></svg></div>
    <p class="cap tipl"><b>Cue tip on the ${s.game === "english" || s.game === "carom" ? "cue ball" : "white"}</b>${s.tipText}</p><p class="cap hit"><b>Contact</b>${s.hitText}</p>
    <label class="raise">Cue ${deg}°${forced ? "*" : ""}<input type="range" min="0" max="74" step="1" value=${deg} aria-label="How far the cue is raised" aria-valuetext=${`${deg} degrees`} onInput=${e => app.current.setElev(+e.target.value * Math.PI / 180)} /></label>
    <button class="rise" onClick=${() => app.current.setView("stand")}>Stand up</button>
  </div>`;
}

// The stretch the object ball has to travel, from above, and the two buttons for what the table gives away.
function Above({ s, app, refs }) {
  const ref = useRef(), S = s.set ?? {}, L = s.lens, on = s.phase === "aim", show = S.over;
  const big = useDrag(ref, { held: (on) => { app.current.held = on ? "over" : null; }, move: (dx) => app.current.area && app.current.swing(dx * app.current.area.r * (app.current.lens?.z ?? 1)), tap: () => app.current.enlarge(), pinch: L ? (...a) => app.current.zoomOver(...a) : null });
  useEffect(() => { const el = ref.current, wheel = (e) => { e.preventDefault(); const r = el.getBoundingClientRect(); app.current.zoomOver(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); }; el.addEventListener("wheel", wheel, { passive: false }); return () => el.removeEventListener("wheel", wheel); }, []);
  return html`<div class=${`above ${L ? "large" : ""} ${on && show ? "" : "away"}`} inert=${!on || !show}><div ref=${ref} class=${`loupe over${L ? "" : big}`} role="button" tabindex="0" aria-pressed=${!!L} aria-label="Overhead: the object ball and the pocket or cushion ahead of it. Show it large" onKeyDown=${e => { if (e.key === "Enter") { e.preventDefault(); app.current.enlarge(); } }}><canvas ref=${refs.overCanvas}></canvas><svg viewBox="0 0 100 100" aria-hidden="true"></svg></div></div>
    <div class=${`opts ${show ? "under" : ""} ${on && !L ? "" : "away"}`} inert=${!on || L}><button onClick=${() => app.current.nextGuide()} aria-label=${`Aiming guide: ${S.guide}. Change it`}><b>Guide</b>${{ long: "Long", short: "Short", off: "Off" }[S.guide]}</button><button aria-pressed=${S.over} aria-label="Overhead loupe" onClick=${() => app.current.toggleOver()}><b>Overhead</b>${S.over ? "On" : "Off"}</button></div>`;
}

function Power({ s, app }) {
  const ref = useRef(), drag = useRef(null), p = s.pull ?? 0;
  const down = (e) => { if (drag.current || app.current.phase !== "aim") return; e.preventDefault(); ref.current.setPointerCapture(e.pointerId); drag.current = { id: e.pointerId, y: e.clientY - app.current.pull * ref.current.offsetHeight * 0.82 }; };
  const move = (e) => { const d = drag.current; if (d?.id === e.pointerId) app.current.setPull((e.clientY - d.y) / (ref.current.offsetHeight * 0.82)); };
  const up = (e) => { const d = drag.current; if (d?.id !== e.pointerId) return; drag.current = null; if (e.type === "pointerup") app.current.release(); else app.current.setPull(0); };
  return html`<div class=${`power ${s.phase === "aim" ? "" : "away"}`} inert=${s.phase !== "aim"}>
    <div class="slot" ref=${ref} role="slider" tabindex="0" aria-orientation="vertical" aria-label="Power: pull down and let go, or use the up and down arrows and Space" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(p * 100)} aria-valuetext=${`${(s.V ?? 0).toFixed(1)} metres a second`} onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up}>
      <div class="stick" style=${{ transform: `translateY(${(0.13 + p * 0.82) / 1.3 * 100}%)` }}></div>
    </div>${p === 0 && html`<span class="pullhint">Pull</span>`}${p > 0 && html`<output class="speed">${p < 0.04 ? "Let go to cancel" : `${s.V.toFixed(1)} m/s`}</output>`}
  </div>`;
}

function Sheets({ s, app, menu }) {
  if (s.choice) return html`<section class="sheet" aria-label="Your choice"><h2>${s.names[s.turn] === "You" ? "Your choice" : `${s.names[s.turn]} chooses`}</h2>${s.choice.options.map((o, i) => html`<button key=${o.id} class=${i ? "" : "primary"} onClick=${() => app.choose(o.id)}>${o.label}</button>`)}</section>`;
  if (!s.over) return null; const w = s.names[s.over.winner], st = s.stats, pc = s.who === "computer", solo = s.who === "solo";
  return html`<section class="sheet" aria-label="Result"><h2>${solo ? (s.over.winner ? "Rack lost" : "Cleared") : w === "You" ? "You win" : `${w} wins`}</h2><p>${s.over.why[0].toUpperCase() + s.over.why.slice(1)}${solo ? `, in ${s.shots} strokes` : ""}.${["snooker", "english", "carom"].includes(s.game) ? ` Best ${s.game === "carom" ? "run" : "break"} ${s.high[0]}${solo ? "" : ` against ${s.high[1]}`}.` : ""}${pc && st?.played > 1 ? ` You have won ${st.won} of ${st.played}.` : ""}</p>
    <button class="primary" onClick=${() => app.start()}>Play again</button><div class="row"><button onClick=${menu}>Change game</button>${s.canUndo && html`<button onClick=${() => app.takeBack()}>Take it back</button>`}</div></section>`;
}

function Menu({ s, app, refs, close }) {
  const S = s.set, set = (k) => (v) => app.change({ [k]: v }), g = S.game, playing = s.game && !s.over, closable = !!s.game, pick = (v) => { app.change({ game: v }); if (!playing) app.backdrop(v); };
  const begin = () => { close(); app.sound.wake(); app.start(); }, resume = () => { close(); app.sound.wake(); if (!playing && s.saved) app.start(s.saved); };
  const left = !playing && s.saved ? GAMES[s.saved.st.game].name : null;
  return html`<dialog ref=${refs.dialog} aria-labelledby="title" onCancel=${e => { if (!closable) e.preventDefault(); }} onClose=${() => { if (app.phase === "menu") refs.dialog.current.showModal(); }}><div class="menu">
    <header><div><h1 id="title">Cues</h1><p>Five cue games with real physics. Free, no account.</p></div>${closable && html`<button class="icon" aria-label="Close" onClick=${close}>✕</button>`}</header>
    <div class="games" role="radiogroup" aria-label="Game">${Object.keys(ABOUT).map(k => html`<label key=${k}><input type="radio" name="game" checked=${g === k} onChange=${() => pick(k)} /><b>${ABOUT[k][0]}</b><span>${ABOUT[k][1]}</span></label>`)}</div>
    <fieldset><legend>Against</legend><${Seg} name="who" value=${S.who} options=${[["computer", "Computer"], ["friend", "A friend here"], ["solo", "On my own"]]} on=${set("who")} />${S.who === "computer" && html`<${Seg} name="level" label="Level" value=${S.level} options=${[["easy", "Easy"], ["medium", "Medium"], ["hard", "Hard"]]} on=${set("level")} />`}</fieldset>
    ${g === "snooker" && html`<fieldset><legend>Reds</legend><${Seg} name="reds" value=${S.reds} options=${[[15, "15"], [10, "10"], [6, "6, a short frame"]]} on=${set("reds")} /></fieldset>`}
    ${(g === "eight" || g === "nine") && html`<fieldset><legend>Calls that count</legend><${Seg} name="calls" value=${S.calls ? "every" : "some"} options=${[["some", g === "eight" ? "Only the 8" : "None"], ["every", "Every shot"]]} on=${v => set("calls")(v === "every")} /><p class="note">${S.calls ? "A pot keeps you at the table only if it is the ball you called, in the pocket you called." : g === "eight" ? "Any of your balls counts in any pocket; the 8 has to go where you call it." : "Any ball counts in any pocket."}${playing ? " From the next game on." : ""}</p></fieldset>`}
    ${g === "english" && html`<fieldset><legend>First to</legend><${Seg} name="points" value=${S.points} options=${[[50, "50"], [100, "100"], [200, "200"]]} on=${set("points")} /></fieldset>`}
    ${g === "carom" && html`<fieldset><legend>Cushions before the second ball</legend><${Seg} name="cushions" value=${S.cushions} options=${[[3, "Three"], [1, "One"], [0, "None"]]} on=${set("cushions")} /></fieldset><fieldset><legend>First to</legend><${Seg} name="caroms" value=${S.caroms} options=${[[5, "5"], [10, "10"], [25, "25"]]} on=${set("caroms")} /></fieldset>`}
    <fieldset><legend>Aiming guide</legend><${Seg} name="guide" value=${S.guide} options=${[["long", "Long"], ["short", "Short"], ["off", "Off"]]} on=${set("guide")} /><p class="note">${{ long: "Shows both balls' paths after the contact.", short: "Shows the line to the contact and the first 20 cm after it.", off: "No lines, rings or cut angles. The right loupe still shows where the balls meet." }[S.guide]}</p></fieldset>
    ${g !== "carom" && S.guide !== "off" && html`<fieldset><legend>Show where to hit the ball</legend><${Seg} name="marks" value=${S.marks ? "on" : "off"} options=${[["off", "No"], ["on", "Yes"]]} on=${v => set("marks")(v === "on")} /><p class="note">${S.marks ? "Rings on the ball in the right loupe mark the contacts that pot it, and turn green when your aim is good." : "Judging the cut is up to you."}</p></fieldset>`}
    <div class="two"><fieldset><legend>Cloth</legend><div class="cloths">${Object.entries(SWATCH).map(([k, c]) => html`<label key=${k} style=${{ "--c": c }}><input type="radio" name="cloth" aria-label=${k} checked=${clothOf(S) === k} onChange=${() => set("cloth")(k)} /></label>`)}</div></fieldset><fieldset><legend>Sound</legend><label class="switch"><input type="checkbox" checked=${S.sound} onChange=${e => { set("sound")(e.target.checked); app.sound.wake(); }} />${S.sound ? "On" : "Off"}</label></fieldset></div>
    <div><details><summary>How to play</summary><ul>
      <li>Every turn starts with you standing at the table. Drag to walk round it or look from higher up, pinch or scroll to come closer, and tap a ball to aim at it. You can also drag from the white towards where it should go.</li>
      <li>Get down to shoot puts you behind the cue. Drag there to turn the aim the way your finger goes, or up and down to raise your eye. Stand up takes you back.</li>
      <li>To call a shot, tap the ball you want to pot and then a pocket. Both get a gold ring, and the overhead loupe shows the way between them. Tap the pocket again to take the call back.</li>
      <li>When the white is in hand, drag it: you look straight down on the table until you let go, and then get down behind the cue.</li>
      <li>The left loupe looks along the cue at the cue ball. Drag in it to choose where the tip lands: high for topspin, low for draw, left or right for side. Past the dashed ring the tip would slip. Tap twice to return to the centre.</li>
      <li>The right loupe looks along the cue ball's path at the ball it will hit. The white circle is the cue ball at the contact, and the white dot is where they touch. Drag sideways for the finest aim. With Show where to hit the ball switched on in the menu, gold rings mark the contacts that pot it, and turn green when your aim is good enough.</li>
      <li>The top loupe looks straight down on the ball you are aiming at and the pocket or cushion ahead of it. Drag sideways in it to swing the ball's path. Tap it to make it large, where two fingers or the scroll wheel zoom and move the picture, and tap again to make it small. The Overhead button hides it.</li>
      <li>The Guide button changes how much is drawn ahead of the stroke: long, short or nothing at all.</li>
      <li>Pull the cue down on the right and let go to shoot. Slide back to the top to cancel.</li>
      <li>Raise the cue to make the ball swerve or jump. An asterisk means a cushion or ball behind the cue ball forces the cue up.</li>
      <li>Keys: left and right arrows aim (with Shift, finely), up and down set the power, Space shoots, V stands up or gets down, G the guide, O the overhead loupe. While that loupe is large, + and − zoom and Escape makes it small.</li></ul></details>
    <details><summary>${ABOUT[g][0]} rules</summary><ul>${RULES[g].map(r => html`<li>${r}</li>`)}</ul></details>
    <details><summary>About the physics</summary><p>Friction, cushions and ball contacts follow published measurements of snooker and pool tables; the carom table is an estimate. Spin, throw, cue-ball deflection, swerve and jumps come out of the same equations, for you, the guide and the computer alike. <a href="https://github.com/oaustegard/oaustegard.github.io/tree/main/games/cues">Sources and code</a> · <a href="/games/">More games</a> · <a href="?log=1">Record a log</a></p></details></div>
    <div class="go">${playing ? html`<button onClick=${begin}>New game</button><button class="primary" onClick=${close}>Back to the table</button>` : html`${left && html`<button onClick=${resume}>Resume ${left}</button>`}<button class="primary" onClick=${begin}>Play ${ABOUT[g][0]}</button>`}</div>
  </div></dialog>`;
}

function Page() {
  const [s, setS] = useState({ phase: "boot" }), app = useRef(null), refs = { canvas: useRef(), tipCanvas: useRef(), hitCanvas: useRef(), overCanvas: useRef(), tipSvg: useRef(), hitSvg: useRef(), field: useRef(), dialog: useRef() };
  const menu = () => { const d = refs.dialog.current; if (!d) requestAnimationFrame(menu); else if (!d.open) d.showModal(); }, close = () => refs.dialog.current.close();
  useEffect(() => {
    let due = false; const el = (k) => refs[k].current, a = (app.current = window.cues = new App({ canvas: el("canvas"), tipCanvas: el("tipCanvas"), hitCanvas: el("hitCanvas"), overCanvas: el("overCanvas"), tipSvg: el("tipSvg"), hitSvg: el("hitSvg"), field: el("field"), notify: () => { if (due) return; due = true; queueMicrotask(() => { due = false; setS(a.snapshot()); }); } }));
    if (GAMES[query.get("game")]) a.set.game = query.get("game"); if (["easy", "medium", "hard"].includes(query.get("level"))) a.set.level = query.get("level"); if (["long", "short", "off"].includes(query.get("guide"))) a.set.guide = query.get("guide");
    const c = el("canvas"), at = (e) => { const r = c.getBoundingClientRect(); return [e.pointerId, e.clientX - r.left, e.clientY - r.top]; };
    c.addEventListener("pointerdown", e => { c.setPointerCapture(e.pointerId); a.down(...at(e)); }); c.addEventListener("pointermove", e => a.move(...at(e))); for (const k of ["pointerup", "pointercancel"]) c.addEventListener(k, e => a.up(e.pointerId));
    c.addEventListener("wheel", e => { e.preventDefault(); a.zoomBy(Math.exp(e.deltaY * 0.001)); }, { passive: false }); document.addEventListener("gesturestart", e => e.preventDefault());
    for (const k of ["pointerup", "touchend", "click", "keydown"]) addEventListener(k, () => a.sound.wake(), { passive: true });
    addEventListener("keydown", e => { if (el("dialog").open || /INPUT|SELECT|BUTTON|SUMMARY/.test(e.target.tagName) && [" ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) return; if (a.key(e)) e.preventDefault(); });
    addEventListener("error", e => window.relay?.error("page", { message: e.message, at: `${e.filename}:${e.lineno}` })); addEventListener("unhandledrejection", e => window.relay?.error("promise", { message: String(e.reason?.message ?? e.reason) }));
    (async () => { await a.open(); const who = query.get("play"), g = a.saved, asked = GAMES[query.get("game")] && query.get("game"), play = ["computer", "friend", "solo"].includes(who);
      if (g && (!asked || asked === g.st.game) && (!play || g.who === who)) {          // straight back to the game that was left
        for (const from of [g, { ...g, stroke: undefined, at: undefined }]) try { await a.start(from); a.say("Back where you left off"); return; } catch (e) { window.relay?.error("resume", { message: e.message, stack: String(e.stack).slice(0, 400) }); }
      }
      if (play) { a.set.who = who; await a.start(); } else { await a.backdrop(a.set.game); menu(); } })();
  }, []);
  const ready = !!s.game;
  return html`<canvas id="stage" ref=${refs.canvas} aria-label="The table"></canvas>
    ${["boot", "load"].includes(s.phase) && html`<p class="loading">Setting the table…</p>`}
    <div class="hud" style=${{ visibility: ready ? "visible" : "hidden" }}><div class="field" ref=${refs.field}></div>
      ${ready && html`<${Bar} s=${s} app=${app.current} menu=${menu} />`}
      <${Deck} s=${s} app=${app} refs=${refs} /><${Power} s=${s} app=${app} /><${Above} s=${s} app=${app} refs=${refs} />
      ${s.phase === "stand" && html`<div class="standing">${s.canUndo && html`<button onClick=${() => app.current.takeBack()}>Take it back</button>`}${s.canPush && html`<button aria-pressed=${s.push} onClick=${() => app.current.togglePush()}>Push out${s.push ? ": on" : ""}</button>`}<button class="primary" onClick=${() => app.current.setView("cue")}>Get down to shoot</button></div>`}
      ${s.phase === "aim" && s.canPush && html`<button class="push" aria-pressed=${s.push} onClick=${() => app.current.togglePush()}>Push out${s.push ? ": on" : ""}</button>`}${s.canUndo && s.phase === "aim" && html`<button class="undo" onClick=${() => app.current.takeBack()}>Take it back</button>`}
      ${s.message && html`<p class=${`toast ${s.message.kind}`} key=${s.message.id} role="status">${s.message.text}</p>`}
      ${s.phase === "play" && html`<button class="skip" onClick=${() => app.current.hurry()}>${s.replaying ? "Slow-motion replay" : s.fast ? "Speeding up" : "Tap to speed up"}</button>`}
      ${ready && html`<${Sheets} s=${s} app=${app.current} menu=${menu} />`}</div>
    ${s.set && html`<${Menu} s=${s} app=${app.current} refs=${refs} close=${close} />`}`;
}
document.querySelector("#app").textContent = ""; render(html`<${Page} />`, document.querySelector("#app"));
