// Local ATProto network for the spaces end-to-end tests: a PDS with spaces on http://localhost:2583
// and a PLC directory on http://localhost:2582, all in memory. Run, from the repo root:
//
//   npm install --no-save @atproto/dev-env@0.7.29      # once; node_modules is gitignored
//   node bsky/tests/spaces/net.mjs &                   # leave it running
//   python3 -m http.server 8000 &                      # the site, at http://127.0.0.1:8000
//   node bsky/tests/spaces/filedrop.e2e.mjs            # then pad.e2e.mjs, pad-legacy.e2e.mjs
//
// Each test makes its own fresh accounts, so they can be rerun against one network. The pages
// treat 127.0.0.1 as a loopback OAuth client, which is what lets them sign in to this PDS.
import { TestNetworkNoAppView } from '@atproto/dev-env'
const net = await TestNetworkNoAppView.create({ pds: { port: 2583 }, plc: { port: 2582 } })
console.log('PDS', net.pds.url, 'PLC', net.plc.url)
setInterval(() => {}, 1 << 30)
