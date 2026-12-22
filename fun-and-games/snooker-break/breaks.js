// The breaks on offer, and what 100,000 plays of each came to. A search over the white's place, aim, speed and
// spin found the shots: for each first red, the one that least often ends in a foul, a white short of baulk or a pot.
import { W, BAULK, D, rackHome } from "./engine.js";
// One professional's typical errors: aim in radians, speed as a share, tip offset as a share of the ball's radius.
export const PRO = { aim: 0.0005, speed: 0.05, tip: 0.04 };
export const aimAt = (y0, red, off) => { const [rx, ry] = rackHome(red), dx = rx - BAULK, dy = ry - y0; return Math.atan2(dy, dx) - Math.asin(off * D / Math.hypot(dx, dy)); };
const shot = (dy, red, off, v, side, vert) => { const y0 = W / 2 + dy; return { y0, aim: aimAt(y0, red, off), v, side, vert }; };
export const BREAKS = {
  end: { name: "End red", by: "the traditional break", text: "The back corner of the pack, struck with heavy right-hand side. About two reds come loose, and the white comes back to baulk off three or four cushions.", red: 11, off: 0.697, shot: shot(-0.056, 11, 0.697, 3.26, 0.5, -0.18) },
  third: { name: "Third red", by: "Shaun Murphy’s break", text: "Higher up the side of the pack and a little fuller, also with right-hand side. About five reds come loose.", red: 4, off: 0.615, shot: shot(-0.235, 4, 0.615, 3.32, 0.5, -0.03) },
};
export const STUDY = {
  end: { n: 100000, foul: 0.0000, pot: 0.0448, short: 0.0160, wrong: 0.0575, loose: 1.94 },
  third: { n: 100000, foul: 0.0000, pot: 0.2806, short: 0.0137, wrong: 0.2855, loose: 5.34 },
  // the opponent's pot chance as every cueing error is multiplied, 20,000 breaks each (100,000 at 1)
  curve: { n: 20000, error: [0, 0.5, 1, 2, 3, 4], end: [0.0352, 0.0335, 0.0448, 0.1494, 0.2609, 0.3282], third: [0.0688, 0.1612, 0.2806, 0.4245, 0.5232, 0.59] },
  // the best break found off each red down the side of the pack, from the back: the opponent's pot chance at a professional's error
  reds: [
    { name: "End red", n: 100000, pot: 0.0448, shot: BREAKS.end.shot },
    { name: "Fourth red", n: 10000, pot: 0.2064, shot: shot(-0.1335, 7, 0.7079, 3.3295, 0.3793, 0.0267) },
    { name: "Third red", n: 100000, pot: 0.2806, shot: BREAKS.third.shot },
    { name: "Second red", n: 10000, pot: 0.4035, shot: shot(-0.0866, 2, 0.6901, 3.089, 0.453, 0.08) },
    { name: "Front red", n: 10000, pot: 0.5968, shot: shot(-0.235, 1, 0.9325, 3.1435, 0.4984, 0.1081) },
  ],
};
