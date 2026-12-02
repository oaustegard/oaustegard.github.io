/**
 * atproto-oauth.js — Bluesky OAuth for the static /bsky/ pages.
 *
 * Loads @atproto/oauth-client-browser from jsDelivr. In production the client
 * is the page's client-metadata JSON (its URL is the client_id); on 127.0.0.1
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
 *   const auth = new BskyOAuth({ metadata: '/bsky/filedrop-client-metadata.json', scope, fallbackScope });
 *   const docId = auth.url.searchParams.get('d');
 *   const res = await auth.init();          // { session, handle, intent } | null
 *   button.onclick = () => auth.signIn(handleInput.value, { intent: 'share' });
 */

const LIB = 'https://cdn.jsdelivr.net/npm/@atproto/oauth-client-browser@0.5.11/+esm';
const WEEK = 7 * 864e5;

export class BskyOAuth {
  /**
   * @param {Object} o
   * @param {string} o.metadata       path of the client metadata JSON on this origin
   * @param {string} o.scope          full scope string to ask for
   * @param {string} [o.fallbackScope] asked for when a server refuses `scope`
   * @param {Function} [o.onStatus]   (text) => void, for "asking again…" notes
   */
  constructor(o) {
    this.metadata = o.metadata;
    this.scope = o.scope;
    this.fallbackScope = o.fallbackScope || 'atproto transition:generic';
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
    const s = this._get('step');
    return s && Date.now() - s.at < WEEK ? s.n : 0;
  }
  currentScope() {
    return [this.scope, this.fallbackScope, 'atproto transition:generic'][this.step];
  }
  /** Move to the next scope after a refusal. False when there is none left. */
  stepDown() {
    const n = this.step;
    if (n >= 2) return false;
    this._set('step', { n: n + 1, at: Date.now() });
    this.onStatus(n === 0
      ? 'Your Bluesky server did not accept the private-space permission; asking without it…'
      : 'Your Bluesky server does not support narrow permissions; asking for general access instead…');
    return true;
  }
  /** Forget a step-down, e.g. when the user asks for private spaces again. */
  resetScope() { this._del('step'); }

  async load() {
    if (this.client) return this.client;
    const { BrowserOAuthClient } = await import(LIB);
    const redirect = location.origin.replace('//localhost', '//127.0.0.1') + this.path;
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
      await client.signInRedirect(h, { scope: this.currentScope() });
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
