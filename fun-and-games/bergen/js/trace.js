// A browser that runs out of memory closes the page without a word to it. So the page leaves a note every two seconds of where it is and what it holds,
// and marks it when it is closed or put in the background in the ordinary way. A note without that mark, found on the next visit, tells of a crash.
import { Q } from "./share.js";
const NOTE = "bergen.note", CRASH = "bergen.crash", read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, write = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { } };
const old = read(NOTE); if (old && !old.closed) write(CRASH, old);
// The visit before this one, if it ended so within the last quarter of an hour.
export const crashed = old && !old.closed && Date.now() - old.t < 9e5 ? old : null;
// The last such note goes into the log as soon as there is one to write to (?log=1).
export function report(log) { const c = read(CRASH); if (c) { log("the last visit ended abruptly", c); if (Q.get("log") === "1") write(CRASH, null); } }
let last = null, at = 0; const close = () => { if (last) write(NOTE, { ...last, closed: true }); at = 0; };
export function note(now, f) { if (now - at < 2000 || document.visibilityState !== "visible") return; at = now; write(NOTE, last = { t: Date.now(), up: Math.round(now / 1000), ...f() }); }
addEventListener("pagehide", close); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") close(); });
write(NOTE, null);
