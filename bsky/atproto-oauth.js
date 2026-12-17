/**
 * atproto-oauth.js — Bluesky OAuth for the static /bsky/ pages.
 *
 * Loads @atproto/oauth-client-browser from jsDelivr. In production the client
 * is /bsky/oauth-client-metadata.json, shared by every page (its URL is the client_id); on 127.0.0.1
 * it is a loopback client, so a page can be signed in to a local development
 * PDS (http://localhost:2583 typed as the handle) without publishing anything.
 *
 * The sign-in is a full-page redirect, which loses the page's query string and
 * fragment (a Pad link keeps its key in the fragment). signIn() stashes the
 * whole URL in sessionStorage and init() puts it back after the callback.
 * A page that reads its URL before init() resolves reads `auth.url`, which is
 * the stashed URL on the callback load and location otherwise. signIn() can
 * also carry an `intent` (say 'share') across the redirect; init() returns it.
 *
 * Scopes step down when a server refuses them: the page's scope first, then
 * `fallbackScope` (no space: grants), then `atproto transition:generic`. The
 * step is remembered for a week per page in localStorage.
 *
 * @example
 *   import { BskyOAuth } from '/bsky/atproto-oauth.js';
 *   const auth = new BskyOAuth({ onStatus });   // the shared client and scope by default
 *   const docId = auth.url.searchParams.get('d');
 *   const res = await auth.init();          // { session, handle, intent } | null
 *   button.onclick = () => auth.signIn(handleInput.value, { intent: 'share' });
 */

const LIB = 'https://cdn.jsdelivr.net/npm/@atproto/oauth-client-browser@0.5.11/+esm';

/*
 * ONE client for every /bsky page that signs in. The browser library keeps one session store and
 * one "current account" per origin, so a page restores whatever session another page on
 * austegard.com made last. Separate client ids per page meant Pad restored Sky Mixtape's session,
 * without Pad's permissions. So every page asks for the union below, through the one client
 * metadata file, and a session from any page works on all of them.
 * Every space: token names its collection: a token without one makes the server look up the
 * space type's Lexicon declaration, which is not published, and sign-in fails invalid_scope.
 */
const REPO = [
  'com.austegard.mixtape.rating', 'com.austegard.mixtape.playlist',
  'com.austegard.filedrop.signal', 'com.austegard.filedrop.declaration',
  'com.austegard.rtc.signal', 'com.austegard.rtc.declaration',
  'com.austegard.pad.outbox', 'sh.tangled.string',
  'app.bsky.graph.list', 'app.bsky.graph.listitem'   /* Six Degrees makes lists */
].map(c => 'repo:' + c);
const SPACE = [
  'space:com.austegard.mixtape?collection=com.austegard.mixtape.playlist&collection=com.austegard.mixtape.rating&manage=create',
  'space:com.austegard.filedrop.inbox?authority=*&collection=com.austegard.filedrop.signal',
  'space:com.austegard.filedrop.inbox?collection=com.austegard.filedrop.signal&manage=create',
  'space:com.austegard.rtc.inbox?authority=*&collection=com.austegard.rtc.signal',
  'space:com.austegard.rtc.inbox?collection=com.austegard.rtc.signal&manage=create',
  'space:com.austegard.pad?authority=*&collection=com.austegard.pad.outbox',
  'space:com.austegard.pad?collection=com.austegard.pad.outbox&manage=create'
];
/* Calls proxied to the Bluesky AppView: Post Search reads the account's saved posts (bookmarks are private). */
const RPC = ['rpc:app.bsky.bookmark.getBookmarks?aud=*'];
export const SHARED_METADATA = '/bsky/oauth-client-metadata.json';
export const SHARED_SCOPE = ['atproto', ...REPO, ...RPC, ...SPACE].join(' ');
/** without the space grants, for a server that refuses them */
export const SHARED_FALLBACK = ['atproto', ...REPO, ...RPC].join(' ');

/** Whether a granted scope string covers the repo writes these pages make. */
export function scopeFits(granted) {
  const g = new Set(String(granted || '').split(/\s+/));
  return g.has('transition:generic') || REPO.every(t => g.has(t));
}
const WEEK = 7 * 864e5;

export class BskyOAuth {
  /**
   * @param {Object} o
   * @param {string} o.metadata       path of the client metadata JSON on this origin
   * @param {string} o.scope          full scope string to ask for
   * @param {string} [o.fallbackScope] asked for when a server refuses `scope`
   * @param {Function} [o.onStatus]   (text) => void, for "asking again…" notes
   */
  constructor(o = {}) {
    this.metadata = o.metadata || SHARED_METADATA;
    this.scope = o.scope || SHARED_SCOPE;
    this.fallbackScope = o.fallbackScope || SHARED_FALLBACK;
    /** true when init() found a session this client can't use (one from an older per-page client) */
    this.stale = false;
    this.onStatus = o.onStatus || (() => {});
    this.path = location.pathname;
    this.loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
    this.client = null;
    this.session = null;
    /* Decided once, at construction: the page-load init() can finish after the user has
       clicked Sign in, and must not mistake that later moment for a callback. */
    this.callback = isCallback();
    this.returnUrl = null;
    if (this.callback) {
      try { this.returnUrl = sessionStorage.getItem(this._key('return')); } catch (e) { /* ignore */ }
      if (!this.returnUrl || !this.returnUrl.startsWith(location.origin + this.path)) this.returnUrl = null;
    }
  }

  /** The page's own URL: on the callback load, the one signIn() left from. */
  get url() { return new URL(this.returnUrl || location.href); }

  _key(k) { return 'bsky-oauth:' + this.path + ':' + k; }
  _get(k) { try { return JSON.parse(localStorage.getItem(this._key(k))); } catch (e) { return null; } }
  _set(k, v) { try { localStorage.setItem(this._key(k), JSON.stringify(v)); } catch (e) { /* private mode */ } }
  _del(k) { try { localStorage.removeItem(this._key(k)); } catch (e) { /* ignore */ } }

  /** 0: the page's scope, 1: without space grants, 2: transition:generic. */
  get step() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem('bsky-oauth:step')); } catch (e) { /* ignore */ }
    return s && Date.now() - s.at < WEEK ? s.n : 0;
  }
  currentScope() {
    return [this.scope, this.fallbackScope, 'atproto transition:generic'][this.step];
  }
  /** Move to the next scope after a refusal. False when there is none left. */
  stepDown() {
    const n = this.step;
    if (n >= 2) return false;
    try { localStorage.setItem('bsky-oauth:step', JSON.stringify({ n: n + 1, at: Date.now() })); } catch (e) { /* ignore */ }
    this.onStatus(n === 0
      ? 'Your Bluesky server did not accept the private-space permission; asking without it…'
      : 'Your Bluesky server does not support narrow permissions; asking for general access instead…');
    return true;
  }
  /** Forget a step-down, e.g. when the user asks for private spaces again. */
  resetScope() { try { localStorage.removeItem('bsky-oauth:step'); } catch (e) { /* ignore */ } }

  async load() {
    if (this.client) return this.client;
    const { BrowserOAuthClient } = await import(LIB);
    const redirect = this.redirect = location.origin.replace('//localhost', '//127.0.0.1') + this.path;
    const clientId = this.loopback
      ? `http://localhost?redirect_uri=${encodeURIComponent(redirect)}&scope=${encodeURIComponent(this.scope + ' transition:generic')}`
      : location.origin + this.metadata;
    /* allowHttp only on loopback, for a local development PDS */
    this.client = await BrowserOAuthClient.load({ clientId, handleResolver: 'https://bsky.social', allowHttp: this.loopback });
    return this.client;
  }

  /**
   * Restore a session, or finish a sign-in redirect. Resolves to
   * { session, handle, intent } or null. Puts back the URL stashed by signIn().
   * `intent` is what signIn() was given, on the callback load only.
   */
  async init() {
    if (this.loopback && location.hostname === 'localhost') {
      location.replace(location.href.replace('//localhost', '//127.0.0.1'));
      return new Promise(() => {});
    }
    const callback = this.callback;
    let res = null;
    try {
      const client = await this.load();
      res = await client.init();
    } catch (e) {
      console.warn('[atproto-oauth] init', e);
      if (callback) this._restoreUrl();
      const h = this._get('lastHandle');
      if (callback && /scope/i.test(String(e)) && h && this.stepDown()) { await this.signIn(h); return null; }
      if (callback) this._takeIntent();
      if (/callback|state|code|scope|denied/i.test(String(e))) throw new Error('Bluesky sign-in failed: ' + (e.message || e));
      return null;
    }
    if (callback) this._restoreUrl();
    const intent = callback ? this._takeIntent() : null;
    if (!res || !res.session) return null;
    /* a session another page made with its own, narrower client: treat as signed out */
    let granted = '';
    try { granted = (await res.session.getTokenInfo(false)).scope; } catch (e) { /* unknown */ }
    if (!scopeFits(granted)) {
      console.warn('[atproto-oauth] restored session lacks this page\'s permissions:', granted);
      this.stale = true;
      return null;
    }
    this.session = res.session;
    return { session: res.session, handle: await handleOf(res.session.did), intent };
  }

  _takeIntent() {
    let v = null;
    try { v = sessionStorage.getItem(this._key('intent')); sessionStorage.removeItem(this._key('intent')); } catch (e) { /* ignore */ }
    return v;
  }

  _restoreUrl() {
    let back = null;
    try { back = sessionStorage.getItem(this._key('return')); sessionStorage.removeItem(this._key('return')); } catch (e) { /* ignore */ }
    if (back && back.startsWith(location.origin + this.path)) history.replaceState(null, '', back);
  }

  /**
   * Redirect to the user's server to sign in. `handle` may be a PDS URL.
   * `intent`, a short string, comes back from init() after the redirect.
   */
  async signIn(handle, { retry = true, intent } = {}) {
    const h = String(handle || '').trim().replace(/^@/, '');
    if (!h) throw new Error('Enter your handle');
    this._set('lastHandle', h);
    try {
      sessionStorage.setItem(this._key('return'), location.href);
      if (intent) sessionStorage.setItem(this._key('intent'), intent);
    } catch (e) { /* ignore */ }
    try {
      const client = await this.load();
      /* the shared client lists every page; without redirect_uri the server returns to the first one */
      await client.signInRedirect(h, { scope: this.currentScope(), redirect_uri: this.redirect });
    } catch (e) {
      if (retry && /scope/i.test(String(e && e.message || e)) && this.stepDown()) return this.signIn(h, { retry: false, intent });
      throw e;
    }
  }

  async signOut() {
    try { if (this.session && this.session.signOut) await this.session.signOut(); } catch (e) { /* ignore */ }
    this.session = null;
  }
}

/** True when this load is an OAuth redirect back (state plus code or error, in the fragment or query). */
function isCallback() {
  for (const raw of [location.hash.slice(1), location.search.slice(1)]) {
    const p = new URLSearchParams(raw);
    if (p.has('state') && (p.has('code') || p.has('error'))) return true;
  }
  return false;
}

/** DID -> handle, through the public AppView, falling back to the DID. */
export async function handleOf(did) {
  try {
    const r = await fetch('https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=' + encodeURIComponent(did));
    if (r.ok) { const j = await r.json(); if (j.handle) return j.handle; }
  } catch (e) { /* offline, or a local DID */ }
  return did;
}
