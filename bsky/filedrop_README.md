# ATProto FileDrop

Browser-to-browser file transfer with ATProto as the signaling channel.
Live at [austegard.com/bsky/filedrop.html](https://austegard.com/bsky/filedrop.html).

File bytes never touch a server: they travel over a DTLS-encrypted WebRTC
data channel directly between the two browsers. ATProto carries only the
few kilobytes of SDP offer/answer text needed to set the connection up, and
since December 2026 that text goes into the other person's private
[ATProto space](https://atproto.com/blog/the-spaces-public-beta-is-now-live)
instead of a public record.

## How it works

WebRTC needs an out-of-band channel to exchange session descriptions
(SDP) before the peer-to-peer connection exists. Traditionally that's a
dedicated signaling server. This app uses each user's own ATProto server
(PDS) instead:

1. Both users open the page and sign in with Bluesky (OAuth: you sign in
   on your own server and come back; the page never sees a password). One
   side adds the other by handle, or shares their address link
   (`filedrop.html?peer=<handle>`; a naked `filedrop.html?<handle>` also
   works), which pre-pairs whoever opens it. The other direction is
   discovered automatically (below), subject to a consent prompt.
2. At sign-in, each account gets an **inbox**: a space
   `at:space/<did>/com.austegard.filedrop.inbox/self` whose policy lets
   anyone write into it and only the owner read it. The page also publishes
   a small public record, `com.austegard.filedrop.declaration/self`, saying
   the inbox exists (Bluesky chat does the same with its declaration
   record).
3. To signal, a peer writes a `com.austegard.filedrop.signal` record into
   the **other** peer's inbox (`com.atproto.space.createRecord`). The record
   sits in the sender's own repo within that space, on the sender's PDS.
4. Each side reads its **own** inbox: the space's writer list says who has
   written, and `listRecords` (with a space credential that the bundled
   `@atproto/lex-space` SDK obtains from the user's PDS) reads their signals.
5. The lexicographically smaller DID creates the WebRTC offer (glare
   avoidance); the other side answers. Once the connection reports
   `connected`, both sides delete their signal records. Stale records are
   also swept at every sign-in and ignored past a 5-minute TTL.
6. Files stream over the data channel in 64 KB chunks with backpressure,
   after an explicit accept from the receiver. The channel is one ordered
   byte stream with no per-chunk framing, so transfers are strictly
   serialized per peer per direction: additional sends queue and start
   when the current one completes, and the receiver declines any offer
   that arrives mid-receive. Every offer carries the file's SHA-256; the
   receiver hashes the assembled bytes and discards the file on mismatch,
   so corruption can't land silently.

Each peer's row says which way the handshake went: **(private)** through
the inboxes, **(public signaling)** through public records.

Handle resolution goes through the public Bluesky AppView; the PDS
endpoint comes from the DID document (`plc.directory` for `did:plc`,
`.well-known/did.json` for `did:web`). The OAuth session is kept by the
browser for this page only.

## Public fallback

A PDS accepts a write into any space address without checking that the
space exists, so a write can't tell the sender whether the peer has an
inbox. That is what the declaration record is for. Before the first signal,
the page reads the peer's declaration: with one, signals go to the inbox;
without one (an older copy of the page, a server without spaces, or a
session whose server refused the space permission), both sides fall back to
the original scheme. The sender writes a public signal record into its own
repo and the receiver polls it with unauthenticated `listRecords`. A
session that can't open its inbox deletes its own declaration, so the
record never promises an inbox nobody reads.

If your server refuses the space permission at sign-in, the page asks again
without it (and, failing that, for general access) and remembers that for a
week.

## Caveats

- **Public signaling exposes your IP.** SDP embeds IP address candidates.
  Through the inboxes, only the other person can read them. In public
  fallback anyone can, for the seconds a handshake takes (plus the TTL as
  a bound). Modern browsers mask local addresses with mDNS names, but the
  server-reflexive (public) IP is visible while a public record exists.
- **Spaces are access control, not encryption.** Your PDS operator can
  read what is stored in your inbox, as it can read the rest of your repo.
- **STUN, no TURN.** A public STUN server discovers each peer's public
  address; it never relays file bytes. Pairs behind symmetric NATs may
  fail to connect. Fixing that requires TURN, which *does* relay traffic,
  and is deliberately not included. Append `#nostun` to the URL to
  disable STUN for same-LAN testing.
- **Discovery.** With inboxes, whoever wrote into yours shows up in its
  writer list, which the page reads every few seconds. In public fallback
  the side that can't initiate (larger DID) writes a `knock` record, and
  the other side finds it through
  [Constellation's](https://constellation.microcosm.blue) backlink index
  (a few seconds of indexing latency), verified against a live, TTL-valid
  record before pairing. Either way, both sides entering each other's
  handle always works.
- **Discovered peers require consent.** Anyone can write into your inbox
  (or a public signal record addressed to your DID), so discovery is an
  open door. Peers you added yourself (typed or via a `?peer=` link) pair
  automatically; anyone else appears as a *wants to connect* request, and
  no connection, offer, or knock happens until you accept. Record
  authorship is bound to the author's repo, so the handle on a request
  can't be forged, but check it's the handle you expect before accepting.
- **What stays public.** The declaration record says your account uses
  FileDrop. With inboxes, nothing else about a transfer is public. In
  public fallback, the records reveal *who* your account exchanges files
  with and *when*, for the seconds they exist. File names and contents
  never touch ATProto.
- **Memory-bound receive.** Incoming files are buffered in RAM before
  the save dialog, so very large files are limited by browser memory.

## Credits

The original concept — pure browser-to-browser WebRTC file drop with a
minimal signaling shim — comes from
[osama2kabdullah/FileDrop](https://github.com/osama2kabdullah/FileDrop).
This version replaces the signaling layer with ATProto records and adds
handle-based identity. An intermediate iteration used a SharePoint list
as the signal store; the WebRTC and file-transfer plumbing here is
inherited from it.
