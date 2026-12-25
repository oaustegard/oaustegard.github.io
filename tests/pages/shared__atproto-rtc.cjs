// bsky/atproto-rtc.js: the sign-in and connections behind Pad and FileDrop on Bluesky.
const kept = JSON.stringify({ did: 'did:plc:a', handle: 'a.example', pds: 'https://pds.example', accessJwt: 'access1', refreshJwt: 'refresh1' });
const visit = (page) => page.evaluate(async (kept) => {
  localStorage.setItem('bsky_session', kept);
  const m = await import('/bsky/atproto-rtc.js'), RTC = m.AtprotoRTC || m.default, me = await new RTC({ persistSession: true }).resumeSession();
  return { signedIn: !!me, stored: JSON.parse(localStorage.getItem('bsky_session'))?.refreshJwt || null };
}, kept);
module.exports = {
  page: '/bsky/pad.html',
  checks: [{
    name: 'opening Pad while the server is down does not sign you out for good',
    url: '/404.html',
    async before({ mock }) { await mock('https://pds.example/**', { status: 503, body: 'down' }); },
    async run({ page, expect }) { expect(await visit(page)).toEqual({ signedIn: false, stored: 'refresh1' }); },
  }, {
    name: 'a sign-in the server has ended is forgotten',
    url: '/404.html',
    async before({ mock }) { await mock('https://pds.example/**', { status: 400, json: { error: 'ExpiredToken', message: 'Token has expired' } }); },
    async run({ page, expect }) { expect(await visit(page)).toEqual({ signedIn: false, stored: null }); },
  }],
};
