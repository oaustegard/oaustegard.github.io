/* ============================================================
   FileDrop app.js (DOM glue)

   meeting.js finds the other page through the lobby, signaling.js owns the
   WebRTC connection and its codes, transfer.js the file protocol, storage.js
   where received bytes land. This module wires them to the page: the links,
   the optional QR codes, the hand-over between tabs, file rows, and picking
   files.

   Every import carries ?v=N, and so do the script tags in fd.html. GitHub
   Pages lets browsers keep a file for ten minutes, so without the number a
   visitor can get a mix of old and new modules after a deploy. Raise it in
   all of them together (tests/page.test.mjs checks that they agree).
   ============================================================ */

import { Signaling, parseCode, codeKind, readCode } from './signaling.js?v=6';
import { Meeting, newSecret, parseMeeting } from './meeting.js?v=6';
import { Sender, Receiver, VERSION } from './transfer.js?v=6';
import { MemorySink, FsaSink, storageAvailable } from './storage.js?v=6';
import { wrapRtcChannel } from './rtc-channel.js?v=6';

const $ = (id) => document.getElementById(id);
const setText = (id, text) => { $(id).textContent = text; };
const setStatus = (text, ok) => { setText('status', text); $('status').className = ok ? 'ok' : ''; console.log('[page]', text); };
const showErr = (text) => { setText('err', text); $('err').classList.add('on'); console.error('[filedrop]', text); };
const clearErr = () => $('err').classList.remove('on');
const visible = () => document.visibilityState === 'visible';

function formatBytes(n) {
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return (i === 0 ? n : n.toFixed(1)) + ' ' + units[i];
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => { s.remove(); reject(new Error('could not load ' + src)); };
    document.head.append(s);
  });
}

/* ---------- screen wake lock ----------
   A sleeping screen ends the connection on a phone. The browser drops the
   lock when the tab is hidden, so take it again on return. */
let wakeLock = null;
let wakeWanted = false;
async function keepAwake() {
  wakeWanted = true;
  try {
    if ('wakeLock' in navigator && !wakeLock && visible()) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch (e) { /* refused, for example on low battery: not fatal */ }
}
function releaseAwake() {
  wakeWanted = false;
  if (wakeLock) wakeLock.release().catch(() => {});
}

/* ================================================================
   Pairing. Normally one link does it: both pages go to the same room of
   the lobby (meeting.js) and connect. When the lobby cannot be reached,
   the page falls back to two links that people carry, an invite and a
   reply (signaling.js). `byHand` says which of the two is on screen.
   ================================================================ */

/* with ?log=1 this page shows its log, and the links it makes ask the other page to do the same */
const logging = new URLSearchParams(location.search).get('log') === '1';
const pageUrl = () => location.origin + location.pathname.replace(/\.html$/, '') + '?b=' + Date.now().toString(36) + (logging ? '&log=1' : '');

const signaling = new Signaling({ pageUrl });
const INVITE_MAX_AGE = 60000;    /* ms: an invite nobody has seen is replaced when it gets older */

/** A random id that stays the same for as long as the storage does. */
function keptId(storage, key) {
  try {
    const known = storage.getItem(key);
    if (known) return known;
    const made = newSecret();
    storage.setItem(key, made);
    return made;
  } catch (e) { return newSecret(); }     /* storage is switched off */
}

/** Duplicating a tab copies its sessionStorage. Is the tab that this id belongs to still open? */
function inUse(id) {
  if (!navigator.locks) return false;
  return new Promise((resolve) => {
    const patience = new AbortController();
    setTimeout(() => patience.abort(), 400);       /* a page that is reloading takes a moment to let go */
    navigator.locks.request('filedrop:' + id, { signal: patience.signal },
      () => { resolve(false); return new Promise(() => {}); }).catch(() => resolve(true));   /* held until this page closes */
  });
}

let who = keptId(sessionStorage, 'filedrop:page');
if (await inUse(who)) {                             /* a copy gets an identity and a link of its own */
  sessionStorage.removeItem('filedrop:page');
  sessionStorage.removeItem('filedrop:room');
  who = keptId(sessionStorage, 'filedrop:page');
  inUse(who);
}

const meeting = new Meeting(signaling, {
  who,
  device: keptId(localStorage, 'filedrop:browser'),
  transferring: () => !!(sending || receiving),
});

let byHand = false;
let invite = null;               /* { code, link, tag, isPublic, at }, by hand only */
let handedOut = false;           /* the invite on screen may be on its way to someone: do not replace it */
let opener = false;              /* this page was opened with someone's link */

function showLink(link, hint) {
  $('invite-text').value = link;
  for (const id of ['btn-copy-link', 'btn-share-link', 'btn-invite-qr']) $(id).disabled = !link;
  setText('invite-hint', hint);
}

function setByHand(on) {
  byHand = on;
  document.body.classList.toggle('by-hand', on);     /* fd.html holds both versions of the text */
}

/** Make a link of this page's own, or show the same one again after a reload: it may be on its way to someone. */
async function openRoom(secret) {
  opener = false;
  invite = null;
  setByHand(false);
  hideQR('invite');
  const known = secret || savedRoom();
  if (known) showLink(roomLink(known), ''); else showLink('', 'Making the link…');
  const room = known || newSecret();
  if (await meeting.join(room)) {
    saveRoom(room);
    showLink(roomLink(room), '');
  } else if (meeting.secret === room) {              /* otherwise they pasted a link in the meantime */
    if (known) { setText('invite-hint', 'FileDrop cannot reach its server and keeps trying. To connect without it, open austegard.com/fd#nolobby'); return; }
    console.log('[filedrop] no lobby: pairing by hand');
    meeting.leave();
    makeInvite();
  }
}

const roomLink = (secret) => pageUrl() + '#r=' + secret;
function savedRoom() { try { return sessionStorage.getItem('filedrop:room'); } catch (e) { return null; } }
function saveRoom(secret) { try { sessionStorage.setItem('filedrop:room', secret); } catch (e) { /* switched off: the link then lasts until a reload */ } }

/** Go to the room of the link that this page was opened with, or that was pasted into it. */
async function joinRoom(secret) {
  opener = true;
  invite = null;
  setByHand(false);
  history.replaceState(null, '', location.pathname + location.search + '#r=' + secret);   /* a reload goes back to the same room */
  $('sender-flow').hidden = true;
  $('opener-flow').hidden = false;
  setStatus('Connecting…');
  setText('opener-title', 'Connecting…');
  setText('opener-text', 'Looking for the other page…');
  await meeting.join(secret);
}

/* What the page says while there is no direct connection. Each function gets whether this page opened a link. */
const GONE = 'Both pages have to be open, and on a phone FileDrop has to be on the screen. They connect by themselves.';
const PAIRING_TEXT = {
  alone: () => [opener || sender ? 'Waiting for the other page' : 'Waiting for them to open the link',
    'The other page is not there right now. ' + GONE],
  pairing: () => ['Connecting…', 'Found the other page. Connecting…'],
  busy: () => ['The link is in use', 'The other page is connected to someone else. This page connects when that ends.'],
  offline: () => ['Offline, trying again…', 'FileDrop cannot reach the server where the two pages meet. Check your internet connection. ' +
    'This page keeps trying.'],
  blocked: () => ['Still trying to connect', 'The two pages found each other, but a direct connection does not come up. Some ' +
    'company networks, VPNs and mobile networks block it. Put both devices on the same Wi-Fi, or switch off a VPN. The pages keep trying.'],
};
for (const [event, text] of Object.entries(PAIRING_TEXT)) {
  meeting.on(event, () => {
    const [status, more] = text();
    if (!byHand && event !== 'offline') setText('invite-hint', '');      /* the lobby is back */
    setStatus(status);
    setText('opener-title', status);
    setText('opener-text', more);
    notice(event === 'blocked' ? { title: 'No direct connection yet', text: more } : lost);
  });
}

/* ---------- by hand ---------- */

async function makeInvite() {
  invite = null;
  handedOut = false;
  setByHand(true);
  hideQR('invite');
  showLink('', 'Making the link…');
  try {
    const made = await signaling.createInvite();
    if (!made) return;
    invite = { ...made, at: Date.now() };
    showLink(invite.link, reachHint(invite));
    takeFromMailbox();
  } catch (e) {
    setText('invite-hint', '');
    showErr('Could not make an invite: ' + e.message);
  }
}

/* Addresses go stale: the laptop slept, the phone changed networks, a router forgot the port. */
function refreshInvite() {
  if (invite && !handedOut && visible() && signaling.awaitingReply && Date.now() - invite.at > INVITE_MAX_AGE) makeInvite();
}
setInterval(refreshInvite, 15000);

const reachHint = (made) => (made.isPublic || location.hash.includes('nostun') ? ''
  : 'Your network hides its public address, so this only works for someone on the same network.');

function handOut() {
  handedOut = true;
  keepAwake();
  setStatus(byHand ? 'Waiting for their reply' : 'Waiting for them to open the link');
}

/** Is there a FileDrop link or code in this text? */
const isLink = (text) => !!(parseMeeting(text) || parseCode(text));

/** Take a link or code of any kind: pasted, scanned or picked up from another tab. */
async function useCode(text) {
  clearErr();
  const secret = parseMeeting(text);
  if (secret) {
    if (secret === meeting.secret) { showErr('That is the link of this page. Send it to the other person.'); return false; }
    $('answer-in').value = '';
    await joinRoom(secret);
    return true;
  }
  const parsed = parseCode(text);
  if (!parsed) { showErr('There is no FileDrop link or code in that text.'); return false; }
  if (invite && parsed.code === invite.code) { showErr('That is your own link. Send it to the other person.'); return false; }
  try {
    if (await codeKind(parsed) === 'invite') {
      await readCode(parsed);           /* a damaged one must not cost this page the link it has given out */
      await answer(parsed);
    }
    else await signaling.applyAnswer(parsed);
    $('answer-in').value = '';
    return true;
  } catch (e) {
    showErr('Could not use that code: ' + e.message);
    return false;
  }
}

async function answer(parsed, showCode) {
  const room = meeting.secret;
  meeting.leave();
  invite = null;
  setByHand(true);
  $('sender-flow').hidden = true;
  $('receiver-flow').hidden = false;
  setStatus('Making the reply…');
  let reply;
  try {
    reply = await signaling.answerInvite(parsed);
  } catch (e) {
    $('receiver-flow').hidden = true;
    $('sender-flow').hidden = false;
    setStatus('Not connected');
    if (room) openRoom(room); else makeInvite();
    throw e;
  }
  if (!reply) return;
  $('answer-out').value = reply.link;
  for (const id of ['btn-copy-answer', 'btn-share-answer', 'btn-reply-qr']) $(id).disabled = false;
  setText('answer-hint', reachHint(reply));
  keepAwake();
  setStatus('Waiting for them to open your reply');
  if (showCode) toggleQR('reply');
}

signaling.on('statechange', ({ kind }) => {
  switch (kind) {
    case 'connecting':
      setStatus('Connecting…');
      break;
    case 'retrying':
      if (signaling.isInviter) setStatus('Still trying. Their page has to be open, and on a phone it has to be on screen.');
      break;
    case 'failed':
      pairByHand('No connection', 'The two devices could not reach each other. Some company networks, VPNs and ' +
        'mobile networks block direct connections. Try the same Wi-Fi on both, or switch off a VPN, and send a new link.');
      break;
    case 'connected': setStatus('Connected ✓', true); break;
    case 'disconnected': setStatus('Connection interrupted…'); break;
    case 'reconnecting': setStatus('Reconnecting…'); break;
    case 'dead': onConnectionDead(); break;
    default: break;
  }
});

/* ---------- a lost connection ----------
   Both pages keep their transfer state. Pages that met in the lobby find each other there again. After pairing
   by hand, either side sends its new link and the other pastes it. */

let lost = null;                 /* { title, text } about the connection that was lost, until there is a new one */

function notice(what) {
  if (!what) { $('reconnect').hidden = true; return; }
  setText('reconnect-title', what.title);
  setText('reconnect-text', what.text);
  if (!$('reconnect').hidden) return;
  $('reconnect').hidden = false;
  $('reconnect').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function pairByHand(title, text) {
  setStatus('Not connected');
  notice(lost = { title, text });
  $('receiver-flow').hidden = true;
  $('sender-flow').hidden = false;
  makeInvite();
}

function onConnectionDead() {
  releaseAwake();
  const unfinished = sending || receiving;
  for (const batch of [sending, receiving]) if (batch) batch.pause('Interrupted');
  const goesOn = unfinished ? ' The transfer then carries on where it stopped.' : '';
  if (meeting.secret) {
    setStatus('Reconnecting…');
    notice(lost = { title: 'Connection lost', text: GONE + goesOn + ' If the other page was closed, open the same link again there.' });
    showLink(roomLink(meeting.secret), '');
    $('sender-flow').hidden = false;
    $('opener-flow').hidden = true;
  } else {
    pairByHand('Connection lost', 'Switching apps on a phone often does this. One of you sends the new link below and the ' +
      'other pastes it into the box on this page.' + goesOn);
  }
}

/* A phone suspends a hidden page and its connections, so look at them when it comes back. */
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (!visible()) { hiddenAt = Date.now(); return; }
  if (wakeWanted) keepAwake();
  if (meeting.secret) { meeting.wake(Date.now() - hiddenAt); return; }
  refreshInvite();
  takeFromMailbox();
  setTimeout(() => signaling.checkAfterResume(), 1200);   /* give a surviving connection time to report itself */
});
window.addEventListener('online', () => meeting.wake(Infinity));

/* Tell the other side at once instead of letting it time out. */
window.addEventListener('pagehide', (ev) => { if (!ev.persisted) signaling.resetPeer(); });
window.addEventListener('beforeunload', (ev) => { if (sending || receiving) ev.preventDefault(); });

/* ================================================================
   A clicked reply link opens a new tab, but the connection it belongs to
   lives in the tab that made the invite. The new tab passes the reply on:
   by BroadcastChannel, and through localStorage for an invite tab that is
   frozen in the background (phones do that) and looks when it wakes up.
   ================================================================ */

const MAILBOX = 'filedrop:reply';
const MAILBOX_MAX_AGE = 15 * 60 * 1000;
const tabs = typeof BroadcastChannel === 'function' ? new BroadcastChannel('filedrop-manual-signal') : null;

function readMailbox() {
  try {
    const mail = JSON.parse(localStorage.getItem(MAILBOX));
    return mail && Date.now() - mail.at < MAILBOX_MAX_AGE ? mail : null;
  } catch (e) { return null; }
}
function writeMailbox(mail) {
  try { if (mail) localStorage.setItem(MAILBOX, JSON.stringify(mail)); else localStorage.removeItem(MAILBOX); } catch (e) { /* private mode */ }
}

/* only the tab whose invite was answered may take the reply */
const isForThisTab = (mail) => !!(mail && signaling.awaitingReply && invite && (mail.tag ? mail.tag === invite.tag : handedOut));

async function takeReply(mail) {
  if (!isForThisTab(mail)) return;
  writeMailbox(null);
  if (await useCode('#a=' + mail.code + (mail.tag ? '&i=' + mail.tag : '')) && tabs) tabs.postMessage({ t: 'ack', code: mail.code });
}
function takeFromMailbox() { takeReply(readMailbox()); }

function waitForHandOver() {
  if (tabs) tabs.addEventListener('message', ({ data }) => { if (data && data.t === 'answer') takeReply(data); });
  window.addEventListener('storage', (ev) => { if (ev.key === MAILBOX && ev.newValue) takeFromMailbox(); });
}

function passOn(parsed) {
  $('sender-flow').hidden = true;
  $('transfer').hidden = true;
  $('courier-flow').hidden = false;
  setStatus('Passing the reply on…');
  const mail = { t: 'answer', code: parsed.code, tag: parsed.tag, at: Date.now() };
  $('courier-code').value = location.href;
  writeMailbox(mail);
  if (tabs) tabs.postMessage(mail);
  const retry = setInterval(() => { if (tabs) tabs.postMessage(mail); }, 700);
  const slow = setTimeout(() => {
    setText('courier-title', 'Go back to your FileDrop tab');
    setText('courier-msg', 'The tab where you made the invite picks up this reply as soon as you switch to it.');
    $('courier-fallback').hidden = false;
    setStatus('Waiting for your other tab');
  }, 2000);
  if (tabs) tabs.addEventListener('message', ({ data }) => {
    if (!data || data.t !== 'ack' || data.code !== mail.code) return;
    clearInterval(retry);
    clearTimeout(slow);
    writeMailbox(null);
    $('courier-fallback').hidden = true;
    setText('courier-title', 'Reply delivered');
    setText('courier-msg', 'The connection continues in the FileDrop tab where you made the invite. You can close this one.');
    setStatus('Delivered ✓', true);
  });
}

/* ================================================================
   Transfer: one batch at a time in each direction.
   ================================================================ */

const DIRECT_DOWNLOAD_MAX = 256 * 1024 * 1024;  /* a larger file goes straight to disk where the browser can do that */
const MANY_FILES = 8;                           /* more than this share one row */

let sender = null;
let receiver = null;
let sending = null;       /* Batch on its way out */
let receiving = null;     /* Batch on its way in */
let shownOffer = null;    /* { offer, accept, decline } waiting for a click */
const outbox = [];        /* [{ items, batch, device }] chosen but not offered yet */
let device = null;        /* the browser at the other end of the last connection, if they met in the lobby */

/** Someone else has connected: what was meant for the previous person must not go to this one. */
function stopTransfers() {
  const reason = 'someone else connected. Choose the files again to send them';
  for (let i = outbox.length - 1; i >= 0; i--) if (outbox[i].device && outbox[i].device !== device) outbox.splice(i, 1)[0].batch.end('bad', 'Stopped: ' + reason);
  sender.cancel(reason);
  receiver.cancel('someone else connected');
}

/** The rows of one collection, and its progress. */
class Batch {
  constructor(files, { verb, oneRow }) {
    this.verb = verb;
    this.samples = [];
    this.rows = [];
    let start = 0;
    for (const f of files) {
      const last = this.rows[this.rows.length - 1];
      if (oneRow && last) { last.size += f.size; last.count++; } else this.rows.push({ name: f.name, start, size: f.size, count: 1, state: '' });
      start += f.size;
    }
    for (const row of this.rows) this._render(row);
  }

  _render(row) {
    row.el = $('file-row').content.firstElementChild.cloneNode(true);
    const folder = row.name.split('/')[0];
    row.el.querySelector('.f-name').textContent = row.count === 1 ? row.name
      : (row.name.includes('/') ? folder + ' (' + row.count + ' files)' : row.count + ' files');
    row.el.querySelector('.f-size').textContent = formatBytes(row.size);
    row.el.querySelector('progress').setAttribute('aria-label', row.name);
    $('files').prepend(row.el);
  }

  _set(row, state, text) {
    row.state = state;
    row.el.className = 'file-row ' + state;
    row.el.querySelector('.f-status').textContent = text;
    if (state === 'ok') row.el.querySelector('progress').value = 1;
  }

  say(text) { for (const row of this.rows) if (!row.state) this._set(row, '', text); }
  pause(text) { this.samples = []; this.say(text); }
  end(state, text) { for (const row of this.rows) if (!row.state) this._set(row, state, text); }

  progress(bytes) {
    const now = performance.now();
    const last = this.samples[this.samples.length - 1];
    if (last && now - last[0] < 100) return;      /* reports can arrive hundreds of times a second */
    this.samples.push([now, bytes]);
    while (this.samples.length > 2 && now - this.samples[0][0] > 3000) this.samples.shift();
    const [t0, b0] = this.samples[0];
    const rate = now - t0 > 400 ? (bytes - b0) / (now - t0) * 1000 : 0;
    for (const row of this.rows) {
      if (row.state) continue;
      const done = Math.min(row.size, bytes - row.start);
      if (done <= 0) break;
      row.el.querySelector('progress').value = done / row.size;
      const left = rate ? Math.ceil((row.size - done) / rate) : 0;
      this._set(row, '', this.verb + ' ' + formatBytes(done) + (rate ? ' · ' + formatBytes(rate) + '/s · ' +
        (left < 90 ? left + ' s' : Math.round(left / 60) + ' min') + ' left' : ''));
    }
  }

  /** File number `fid` has arrived. With a blob, it also gets a Save link that keeps working. */
  received(fid, name, blob) {
    const row = this.rows.length === 1 ? this.rows[0] : this.rows[fid];
    if (row.count > 1) return;            /* the shared row is done when the batch is */
    if (!blob) { this._set(row, 'ok', 'Checked and saved ✓'); return; }
    this._set(row, 'ok', 'Checked ✓ In your downloads, or ');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);   /* kept until the page closes: a phone asks first, and the answer can take a while */
    a.download = name.split('/').pop();
    a.textContent = 'save it again';
    row.el.querySelector('.f-status').append(a);
    downloads.push(a);
    if (downloads.length === 1) nextDownload();
  }
}

/* browsers drop downloads that start at the same moment */
const downloads = [];
function nextDownload() {
  if (!downloads.length) return;
  downloads[0].click();
  setTimeout(() => { downloads.shift(); nextDownload(); }, 300);
}

function wireReceiver() {
  receiver.onOffer((offer, accept, decline) => {
    shownOffer = { offer, accept, decline };
    const n = offer.files.length;
    setText('toast-title', n === 1 ? 'Incoming file' : 'Incoming files');
    setText('toast-file', (n === 1 ? offer.files[0].name : n + ' files') + ' · ' + formatBytes(offer.totalSize));
    $('toast').classList.add('on');
    document.title = '● Incoming · FileDrop';
  });
  receiver.on('withdrawn', closeToast);
  receiver.on('progress', ({ bytes }) => { if (receiving) receiving.progress(bytes); });
  receiver.on('file', ({ fid, name, blob }) => { if (receiving) receiving.received(fid, name, blob); });
  receiver.on('done', () => { if (receiving) receiving.end('ok', 'Checked and saved ✓'); receiving = null; });
  receiver.on('failed', ({ reason }) => { if (receiving) receiving.end('bad', 'Stopped: ' + reason); receiving = null; });
  receiver.on('outdated', () => warnOutdated());
}

function closeToast() {
  shownOffer = null;
  $('toast').classList.remove('on');
  document.title = pageTitle;
}
const pageTitle = document.title;

$('accept-btn').addEventListener('click', () => {
  if (!shownOffer) return;
  const { offer, accept } = shownOffer;
  closeToast();
  const many = offer.files.length > 1;
  const toDisk = many ? storageAvailable('folder') : storageAvailable('file') && offer.totalSize > DIRECT_DOWNLOAD_MAX;
  receiving = new Batch(offer.files, { verb: 'Received', oneRow: toDisk && offer.files.length > MANY_FILES });
  receiving.say('Waiting for data…');
  accept(toDisk ? new FsaSink() : new MemorySink());
});

$('decline-btn').addEventListener('click', () => {
  if (!shownOffer) return;
  const { decline } = shownOffer;
  closeToast();
  decline();
});

function queueSend(items) {
  if (!items.length) return;
  const files = items.map(({ file, path }) => ({ name: path, size: file.size }));
  const batch = new Batch(files, { verb: 'Sent', oneRow: files.length > MANY_FILES });
  batch.say(sender ? 'Queued' : 'Goes out when you are connected');
  outbox.push({ items, batch, device: signaling.isUp ? device : null });
  sendNext();
}

async function sendNext() {
  if (sending || !sender || !outbox.length) return;
  const { items, batch } = outbox.shift();
  sending = batch;
  batch.say('Waiting for them to accept…');
  try {
    const { status, reason } = await sender.send(items);
    if (status === 'done') batch.end('ok', 'Sent ✓');
    else if (status === 'declined') batch.end('bad', 'Declined by the other side');
    else batch.end('bad', 'Stopped: ' + reason);
  } catch (e) {
    batch.end('bad', 'Stopped: ' + e.message);
  }
  sending = null;
  sendNext();
}

function warnOutdated() {
  showErr('The other page is running a different version of FileDrop. Reload both pages and pair again.');
}

signaling.on('channelopen', (dc) => {
  clearErr();
  lost = null;
  setStatus('Connected ✓', true);
  for (const id of ['sender-flow', 'receiver-flow', 'opener-flow', 'reconnect']) $(id).hidden = true;
  stopScan();
  keepAwake();
  setText('drop-hint', 'Either of you can send, as often as you like.');

  const channel = wrapRtcChannel(dc, signaling.maxMessageSize);
  const noHello = setTimeout(warnOutdated, 5000);
  channel.onMessage((data) => {
    if (typeof data !== 'string' || !data.startsWith('{"type":"HELLO"')) return;
    clearTimeout(noHello);
    if (JSON.parse(data).v !== VERSION) warnOutdated();
  });
  channel.onClose(() => clearTimeout(noHello));
  channel.send(JSON.stringify({ type: 'HELLO', v: VERSION }));

  const previous = device;
  device = meeting.secret && meeting.partner ? meeting.partner.device : null;
  if (sender && previous && device && previous !== device) stopTransfers();

  if (!sender) {
    receiver = new Receiver(channel);
    sender = new Sender(channel);
    sender.on('progress', ({ bytes }) => { if (sending) sending.progress(bytes); });
    wireReceiver();
  } else {
    receiver.resume(channel);     /* the same objects carry an unfinished transfer over to the new connection */
    sender.resume(channel);
  }
  sendNext();
});

/* ---------- choosing files ---------- */

const itemsFromFileList = (list) => Array.from(list, (file) => ({ file, path: file.webkitRelativePath || file.name }));

async function walkEntry(entry, prefix, out) {
  if (entry.isFile) {
    const file = await new Promise((resolve) => entry.file(resolve, () => resolve(null)));
    if (file) out.push({ file, path: prefix + entry.name });
  } else if (entry.isDirectory) {
    const reader = entry.createReader();
    for (;;) {      /* readEntries() hands out a large folder in portions */
      const entries = await new Promise((resolve) => reader.readEntries(resolve, () => resolve([])));
      if (!entries.length) return;
      for (const e of entries) await walkEntry(e, prefix + entry.name + '/', out);
    }
  }
}

async function filesFromDrop(dt) {
  const entries = Array.from(dt.items || [], (item) => item.webkitGetAsEntry && item.webkitGetAsEntry()).filter(Boolean);
  if (!entries.length) return itemsFromFileList(dt.files);
  const out = [];
  for (const entry of entries) await walkEntry(entry, '', out);
  return out;
}

for (const [button, input] of [['btn-pick', 'file-input'], ['btn-pick-dir', 'dir-input']]) {
  $(button).addEventListener('click', () => { $(input).value = ''; $(input).click(); });
  $(input).addEventListener('change', () => queueSend(itemsFromFileList($(input).files)));
}
if (!('webkitdirectory' in $('dir-input'))) $('btn-pick-dir').hidden = true;

/* the whole window takes a drop: a file that misses the box would otherwise open in this tab and end the connection */
const carriesFiles = (ev) => ev.dataTransfer && Array.from(ev.dataTransfer.types).includes('Files');
window.addEventListener('dragover', (ev) => {
  if (!carriesFiles(ev)) return;
  ev.preventDefault();
  $('dropzone').classList.add('hover');
});
window.addEventListener('dragleave', (ev) => { if (!ev.relatedTarget) $('dropzone').classList.remove('hover'); });
window.addEventListener('drop', async (ev) => {
  if (!carriesFiles(ev)) return;
  ev.preventDefault();
  $('dropzone').classList.remove('hover');
  if (!$('transfer').hidden) queueSend(await filesFromDrop(ev.dataTransfer));
});

/* ================================================================
   QR codes, for two devices next to each other. The libraries load on
   first use.
   ================================================================ */

function hideQR(which) {
  $(which + '-qr-block').hidden = true;
  $('btn-' + which + '-qr').setAttribute('aria-expanded', 'false');
}

async function toggleQR(which) {
  const button = $('btn-' + which + '-qr');
  if (button.getAttribute('aria-expanded') === 'true') { hideQR(which); return; }
  /* &q=1 tells the page that opens it to show its reply as a QR code too */
  const link = which === 'invite' ? $('invite-text').value + (byHand ? '&q=1' : '') : $('answer-out').value;
  if (which === 'invite') handOut();
  try {
    if (typeof qrcode !== 'function') await loadScript('/scripts/vendor/qrcode-generator.js');
    const qr = qrcode(0, 'L');            /* 0 = smallest size that fits */
    qr.addData(link);
    qr.make();
    $(which + '-qr').src = qr.createDataURL(8, 4);
    $(which + '-qr-block').hidden = false;
    button.setAttribute('aria-expanded', 'true');
  } catch (e) {
    showErr('No QR code: ' + e.message + '. Send the link instead.');
  }
}

let scanStream = null;
let scanning = 0;               /* changes when a scan starts or stops */

async function startScan() {
  clearErr();
  const run = ++scanning;
  const video = $('scan-video');
  let read;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    if (run !== scanning) { stream.getTracks().forEach((t) => t.stop()); return; }
    scanStream = stream;
    read = await makeQRReader();
  } catch (e) {
    stopScan();
    showErr('Cannot scan: ' + e.message + '. Paste the link instead.');
    return;
  }
  video.srcObject = scanStream;
  await video.play().catch(() => {});
  $('scanner').classList.add('on');
  $('scanner').scrollIntoView({ behavior: 'smooth', block: 'center' });
  keepAwake();
  while (run === scanning) {
    const text = video.videoWidth ? await read(video).catch(() => null) : null;
    if (text && run === scanning && isLink(text)) { stopScan(); await useCode(text); return; }
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
}

function stopScan() {
  scanning++;
  if (scanStream) scanStream.getTracks().forEach((t) => t.stop());
  scanStream = null;
  $('scan-video').srcObject = null;
  $('scanner').classList.remove('on');
}

/** A function from a video frame to the text of the QR code in it: the browser's own reader, or jsQR. */
async function makeQRReader() {
  if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
    const detector = new BarcodeDetector({ formats: ['qr_code'] });
    return async (video) => { const [found] = await detector.detect(video); return found && found.rawValue; };
  }
  if (typeof jsQR !== 'function') await loadScript('/scripts/vendor/jsqr.js');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    ctx.drawImage(video, 0, 0);
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const found = jsQR(data, width, height, { inversionAttempts: 'dontInvert' });
    return found && found.data;
  };
}

/* ================================================================
   Buttons
   ================================================================ */

async function copy(field, hint, text) {
  try {
    await navigator.clipboard.writeText($(field).value);
  } catch (e) {
    $(field).focus();
    $(field).select();
    text = 'Copying was blocked. The link is selected: copy it by hand.';
  }
  setText(hint, text);
}

/* the system share sheet, on devices where messaging apps hang off it */
const canShare = !!navigator.share && matchMedia('(pointer: coarse)').matches;
async function share(field) {
  try { await navigator.share({ url: $(field).value }); } catch (e) { if (e.name !== 'AbortError') showErr('Sharing failed. Copy the link instead.'); }
}
for (const id of ['btn-share-link', 'btn-share-answer']) $(id).hidden = !canShare;
if (canShare) { for (const id of ['btn-copy-link', 'btn-copy-answer']) $(id).classList.remove('primary'); }

const sent = 'Copied. Paste it into a chat or an email.';
$('btn-copy-link').addEventListener('click', () => { handOut(); copy('invite-text', 'invite-hint', sent); });
$('btn-share-link').addEventListener('click', () => { handOut(); share('invite-text'); });
$('invite-text').addEventListener('focus', () => { if ($('invite-text').value) handOut(); });
$('btn-new-link').addEventListener('click', () => {
  try { sessionStorage.removeItem('filedrop:room'); } catch (e) { /* switched off */ }
  $('opener-flow').hidden = true;
  $('sender-flow').hidden = false;
  setStatus('Not connected');
  history.replaceState(null, '', location.pathname + location.search);
  openRoom();
});
$('btn-invite-qr').addEventListener('click', () => toggleQR('invite'));

$('btn-copy-answer').addEventListener('click', () => copy('answer-out', 'answer-hint', sent + ' Then come back to this page.'));
$('btn-share-answer').addEventListener('click', () => share('answer-out'));
$('btn-reply-qr').addEventListener('click', () => toggleQR('reply'));
$('btn-copy-courier').addEventListener('click', () => copy('courier-code', 'courier-hint', 'Copied.'));

$('answer-in').addEventListener('input', () => { if (isLink($('answer-in').value)) useCode($('answer-in').value); });
$('btn-connect').addEventListener('click', async () => {
  let text = $('answer-in').value.trim();
  if (!text) {
    try { text = await navigator.clipboard.readText(); } catch (e) { $('answer-in').focus(); return; }   /* not allowed: they can paste */
  }
  useCode(text);
});
$('btn-scan').addEventListener('click', startScan);
$('btn-scan').hidden = !(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
$('btn-scan-cancel').addEventListener('click', stopScan);

/* ---------- start ---------- */

/* fd?log=1 shows a live log of this page, to find out what happened on a phone (see oaustegard/experiments gpu-bridge) */
if (logging) {
  /* before anything else happens, so that the log is complete */
  await loadScript('https://experiments.austegard.com/gpu-bridge/web/relay.js')
    .then(() => Relay.start({ page: 'fd', build: 'v6' })).catch(() => {});
}

/* iMessage fetches a link to draw its preview, under these names: that is not the other person */
const isPreview = /facebookexternalhit|twitterbot/i.test(navigator.userAgent);

const opened = parseCode(location.hash);
const meetAt = parseMeeting(location.hash);
if (opened && opened.kind === 'reply') {
  passOn(opened);
} else if (!isPreview) {
  waitForHandOver();
  window.addEventListener('hashchange', () => { if (isLink(location.hash) || location.hash.includes('nolobby')) location.reload(); });
  if (meetAt) {
    joinRoom(meetAt);
  } else if (opened) {
    answer(opened, /&q=1/.test(location.hash)).catch((e) => showErr('Could not use that invite: ' + e.message));
    history.replaceState(null, '', location.pathname + location.search);   /* a reload must not answer a used invite */
  } else if (location.hash.includes('nolobby')) {
    makeInvite();              /* fd#nolobby: pair by hand, with no server of ours involved */
  } else {
    openRoom();
  }
}
