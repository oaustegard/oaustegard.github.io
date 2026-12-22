# FileDrop protocol, version 3

How FileDrop (`fd.html`, served at `/fd`) pairs two browsers and moves files between them over one WebRTC data channel. The
pages find each other through a small server, the lobby (the page calls it the meeting place). The files never pass through a server.
Two test suites check what is written here. Run them from the root of the repository before every push; nothing runs them for you:

```
node --test scripts/fd/tests/*.test.mjs     # the modules
npx playwright test tests/fd.spec.js        # two pages in a real browser
```

Before a push that changes `meeting.js` or `signaling.js`, also run the lab, which needs Linux and root. It puts the two browsers
behind simulated home routers and suspends one of them, as a phone does:

```
cd scripts/fd/tests/lab
bash lab.sh up 1; NODE_PATH=$(npm root -g) node phone.mjs 1 phone-makes; bash lab.sh down 1
```

## Modules

```
meeting.js      finds the other page through the lobby, again and again if needed. No DOM.
signaling.js    the WebRTC connection: offers, invites, replies, retries. Yields an open channel.
sdp-codec.js    WebRTC's session description <-> the code in a link (format described there)
rtc-channel.js  RTCDataChannel -> ChannelAdapter
transfer.js     Sender and Receiver. No DOM, WebRTC or file system.
storage.js      where received bytes go: MemorySink, FsaSink
app.js          the page
```

The poker and mahjong games (`scripts/tabletop/net.js`) use the `Signaling` class from `signaling.js` too.
Check them before changing `createInvite`, `applyAnswer`, `answerInvite`, `resetPeer`,
`checkAfterResume` or the `kind` values of the `statechange` event, which the games show to players.

Every import and script tag of FileDrop carries the same `?v=N`. Raise N in all of them with every change:
GitHub Pages lets browsers cache files for ten minutes, and old and new modules do not work together.
N is separate from the protocol version that the pages send each other.

## Pairing

One person opens `/fd`, which shows a link, and sends it. The other opens it, and the two pages connect.

| link | carries |
|---|---|
| `/fd?b=<time>#r=<secret>` | the normal link. `secret` is 128 random bits |
| `/fd?b=<time>#o=<code>` | an invite, for pairing by hand (below). `&q=1` asks the page that opens it to show its reply as a QR code |
| `/fd?b=<time>#a=<code>&i=<tag>` | the reply to an invite. `tag` is a hash of the invite it answers |

Browsers do not send the part after `#` to the website. `<time>` only makes each link unique, so that no cached
page is used. A page opened with `?log=1` shows its log and puts `log=1` into its links as well.

### Through the lobby

`workers/rally-lobby` is a small Cloudflare Worker that passes messages between the pages in a room and
stores nothing. The Tilt Rally game runs on the same Worker, so a change to it affects both. The lobby gives every connection
an id, which is new each time a page comes back. `meeting.js` derives two things from the secret in the link with SHA-256: the
name of the room, and an AES-GCM key. The lobby sees the room name and `{ t: 'fd', to, x }`: the type that all of FileDrop's
messages have, the lobby id of the page it is for (nobody named: everyone in the room), and an encrypted message, one of these:

| message | meaning |
|---|---|
| `here { who, device, up, keeps }` | sent on entering the room, when the direct connection is lost, after a failed attempt, and in reply to another page's `here`. `who` is a random id of the page (kept in `sessionStorage`, so it survives a reload), `device` one of the browser (kept in `localStorage`), `up` the `who` of the page it is connected to, `keeps` the `device` it holds the place for (below) |
| `offer { n, sdp, who, device, keeps }`, `answer { n, sdp }`, `addr { n, c }` | the WebRTC descriptions and addresses of attempt `n`. Addresses follow as the browser finds them |
| `busy` | this page is connected to someone else |

- Of two pages that hear each other, the one with the higher lobby id makes the offer. Who made the link plays no
  part, so both people can use the link to get back to FileDrop.
- An attempt that has not connected after 12 s is given up. The next one follows after a pause that grows from 1 s to
  30 s, for as long as the page is open. After two failed attempts the page says that the network may block direct connections.
- A page that hears `here` from its partner after the partner has taken part in the attempt starts a new one at once,
  because the partner has given up on it.
- The pages stay in the room while they are connected. When the connection is lost, both say `here`
  and make a new one, and the transfer goes on.
- **Phones.** iOS suspends the browser when someone switches to another app, for example to send the link, and
  its network connections are gone for good while the page still reports them as open. When the page is on screen
  again it sends a `PING` over the data channel. Without a sign of life within 3 s (6 s during a transfer) it enters the room again
  and pairs anew.
- A room connects two pages. A third page is sent `busy`. It connects when one of the two leaves.
- Two tabs of one browser can be connected to each other, for example when someone opens their own link. When a page with
  another `device` arrives, it replaces one of the two tabs, unless files are moving between them.
- When the connection is lost in the middle of a transfer, the page holds the place for the lost `device` for 2 minutes, and
  sends `busy` to all others. It names the device in `keeps`. A page on that device prefers a partner that holds its place to any
  other partner. That matters after a reload: the page has forgotten the transfer, but the sender offers it the files again.
- Unfinished and queued files are only ever offered to the `device` they were chosen for. If another one connects, they stop with a message.
- `who` has to be unique. A duplicated tab starts with a copy of the `sessionStorage`, so each page holds a Web Lock
  named after its `who`. A page that finds the lock taken gets a new `who`, and forgets the secret of the link that the first tab made.
- The page that made the link keeps the secret in `sessionStorage`, and the page that opened it keeps it in its address.
  Both find each other again after a reload, but an unfinished transfer does not carry on: it starts over if the receiving page
  was reloaded, and stops if the sending page was.

### By hand

When the lobby does not answer within 5 s, or the page was opened as `/fd#nolobby`, people pair with two links, the invite (`#o=`)
and the reply (`#a=`) in the table above. The first page makes the invite, and the page that opens it makes a reply to send
back. When the first person opens the reply, the data channel opens. The `<code>` in both links holds what the other browser needs to
connect, including the network addresses of the browser that made it. The poker and mahjong games pair only this way.

- Until someone copies, shares or selects the invite, or shows its QR code, it is replaced every 60 s, because
  addresses go stale.
- To learn its public address, the browser asks a STUN server (Google's or Cloudflare's). The code is
  ready 250 ms after that address arrives, or after 3 s without one.
- A reply whose `i=<tag>` belongs to another invite is refused, because applying it would use up the pending invite.
- A reply link opened in the inviting browser passes the reply to the tab that made the invite: by
  BroadcastChannel, and through `localStorage` for a tab that is frozen in the background.
- While it waits, a page restarts the attempt to connect again and again: it passes the other side's addresses to
  `addIceCandidate()` once more, each with a new `foundation` (the candidate's id), because browsers ignore an exact copy. Without
  this, a reply opened late would never connect: home routers let packets in only from addresses their own side is
  sending to, and Chromium stops sending about 15 s after the reply is made.
- The replying page keeps trying for 15 minutes after it made the reply, and the inviting page for 3
  minutes after it received the reply. Then the page says that there is no connection and offers a new link.
- When iOS suspends either page, this way of pairing fails, because the addresses in the links are then dead.

### Networks that block direct connections

Two pages on such networks cannot be paired in either way, because there is no relay (TURN) to pass the files along.

## Interfaces

`new Sender(channel)` sends with `send(files)`, which resolves to `{ id, status, reason }`. `files` holds `File`s
or `{ file, path }`, and `status` is `done`, `declined` or `failed`.
`new Receiver(channel)` takes a callback, `onOffer((offer, accept, decline) => …)`, and `accept(sink)` starts the transfer.
Both have `on(event, cb)` and `resume(channel)`; the events are listed above each class in `transfer.js`.
A page has one of each on the same channel, so both sides can send at once. A `Sender` handles one
collection (the files offered together) at a time, and `app.js` queues the rest.

`channel` and `sink` are:

```
ChannelAdapter {
  send(data)                    // string (control) or ArrayBuffer (chunk)
  onMessage(cb)                 // cb(string | ArrayBuffer)
  onClose(cb)
  bufferedAmount, bufferedAmountLowThreshold, onBufferedAmountLow(cb)
  maxMessageSize                // the chunk size is reduced to fit
}

StorageSink {
  async begin(offer)            // ask where to save; an AbortError declines the offer
  async openFile(meta) -> handle
  async write(handle, offset, bytes)
  async closeFile(handle) -> { blob }   // blob is null when the file is already on disk
  async finish()
  async abort()                 // throw away unfinished files
}
```

Files are opened one at a time, when their turn comes. An empty file is opened and closed without a `write`.

## Messages

Control messages are JSON strings. `HELLO` goes both ways as soon as the channel opens; if none
arrives within 5 s, or its `v` differs, the page asks for a reload on both sides. `signaling.js` handles `PING`, `PONG` and
the `ICE_*` messages, which restart a connection over its own channel, and `transfer.js` ignores them.

| from | message | meaning |
|---|---|---|
| both | `HELLO { v }` | the version this page speaks |
| sender | `OFFER { v, id, resume, totalSize, chunkSize, nfiles, files }` | the collection, with the first part of its file list |
| sender | `FILES { id, files }` | more of the list. No message holds more than about 40,000 characters of it |
| receiver | `ACCEPT { id, fid, index }` | send from this chunk on. Also sent mid-transfer, to go back |
| receiver | `DECLINE { id }` | the person said no, or closed the save dialog |
| receiver | `ACK { id, bytes }` | bytes checked and handed to the sink so far, after every 128 KB |
| receiver | `DONE { id }` | everything is stored |
| both | `ABORT { id, from, reason }` | stop this collection. `from` is `sender` or `receiver`, because a page can be both |

An entry in `files` is `{ fid, name, size, mime }`, where `name` can contain folders. `id` is a hash of
names, sizes and dates.

A chunk is one binary message:

```
offset 0   u8   kind = 2       (chunk)
offset 1   u8   unused
offset 2   u16  fid            little-endian
offset 4   u32  index          little-endian
offset 8   32 bytes            SHA-256 of the payload
offset 40  payload             chunkSize bytes (128 KB, or less if the channel requires it), fewer at the end of a file
```

The hash catches damage and programming errors. Encryption and protection against tampering come from WebRTC (DTLS).

## Transfer

After `ACCEPT` the sender sends every chunk of every file in order, the receiver answers with `ACK`s, and
`DONE` ends the transfer. The receiver keeps one position `(fid, index)`: everything before it is stored. Chunks are hashed in
parallel and stored in order.

- A chunk before the position is ignored. A chunk after it, or one that fails its hash, makes the
  receiver send `ACCEPT` with its position, and the sender goes back there. It does not repeat the
  request while it waits for that chunk. When the same chunk arrives damaged a sixth time, the transfer stops.
- **After a lost connection** both pages keep their state in memory, so a reload loses it. Pages that met in
  the lobby connect again by themselves; pages paired by hand need a new link. On the new channel the sender repeats its
  offer with `resume: true`; the receiver recognises the `id` and answers with its position, or with
  `DONE` if only that message was lost. Nobody is asked to accept again.

### Send limit

The sender limits the bytes that have been sent and not acknowledged with an `ACK`. The limit starts at
256 KB. It then becomes 1.3 times what the link delivers in one round trip, measured from the `ACK`s,
between 256 KB and 16 MB. A slow disk on the receiving side holds the sender back in the same way.

Do not raise the starting limit or the factor without measuring on a link with delay and a small queue.
Chromium sends a large burst at full speed, loses part of it, and then speeds up again by only about one
packet per round trip: on a simulated 100 Mbit/s, 40 ms link, a start of 1 MB gives under 0.1 MB/s, and
256 KB gives 10 MB/s.

## Saving

| offer | Chrome and Edge | other browsers |
|---|---|---|
| one file, up to 256 MB | `MemorySink` | `MemorySink` |
| one larger file | `FsaSink`, to a file the person chooses | `MemorySink` |
| several files or a folder | `FsaSink`, to a folder the person chooses | `MemorySink` |

`MemorySink` collects each file in Blobs, and the page downloads it when it is complete. `FsaSink` writes to
disk as the bytes arrive, through the File System Access API, and replaces a file of the same name. `safePath` in `storage.js` keeps received
names inside the chosen folder.
