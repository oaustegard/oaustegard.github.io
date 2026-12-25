// scripts/tabletop/net.js: the connection between phones in Poker and Mahjong. The host of an invite link may be a stranger.
module.exports = {
  page: '/games/poker/',
  checks: [{
    name: 'a message from the other phone arrives whole, but cannot bring HTML along',
    async run({ page, expect }) {
      const got = await page.evaluate(async () => {
        const { GuestNet } = await import('/scripts/tabletop/net.js'), got = [], dc = new EventTarget(); dc.readyState = 'open'; dc.send = () => {};
        const guest = new GuestNet({ onOpen() {}, onMessage: (m) => got.push(m), onClose() {}, onStatus() {} }, { label: 'test' });
        guest.sig._emit('channelopen', dc);
        const say = (text) => dc.dispatchEvent(new MessageEvent('message', { data: text }));
        say(JSON.stringify({ t: 'state', view: { handNo: '<img src=x onerror="window.__xss=1">', pot: 120, streetName: 'Turn & river' }, info: { names: ['Åse', 'Bjørn "B"'], maxHands: null } }));
        say('{"t":"state","view":{"handNo":"\\u003cimg src=x onerror=window.__xss=1>"}}'); say('not json');
        const box = document.createElement('div'); document.body.append(box); box.innerHTML = got.map((m) => 'hand ' + m.view.handNo).join(' '); await new Promise((r) => setTimeout(r, 200));
        return { got, tags: box.children.length, xss: window.__xss };
      });
      expect(got.tags).toBe(0); expect(got.xss).toBeUndefined(); expect(got.got).toHaveLength(2);
      expect(got.got[0].view).toMatchObject({ pot: 120, streetName: 'Turn & river' }); expect(got.got[0].info).toEqual({ names: ['Åse', 'Bjørn "B"'], maxHands: null });
    },
  }],
};
