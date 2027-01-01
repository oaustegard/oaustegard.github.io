// The computer player, off the page's own thread.
import { load } from "./rules.js";
import { think } from "./ai.js";
onmessage = ({ data }) => { try { postMessage({ id: data.id, answer: think(load(data.state), data.level, data.seed, data.ms) }); } catch (e) { postMessage({ id: data.id, error: `${e.message}\n${e.stack}` }); } };
