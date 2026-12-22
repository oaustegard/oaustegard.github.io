# FileDrop protocol, version 3

How `/fd` pairs two browsers and moves files between them over one WebRTC data channel. There is
no signaling server and no relay: two people carry the connection details in links.
Two test suites check what is written here:

```
node --test scripts/fd/tests/*.test.mjs     # the modules
npx playwright test tests/fd.spec.js        # two pages in a real browser
```

## Modules

```
signaling.js    the WebRTC connection: invites, replies, retries. Yields an open channel.
sdp-codec.js    WebRTC's session description <-> the code in a link (format described there)
rtc-channel.js  RTCDataChannel -> ChannelAdapter
transfer.js     Sender and Receiver. No DOM, WebRTC or file system.
storage.js      where received bytes go: MemorySink, FsaSink
app.js          the page
```

The poker and mahjong games (`scripts/tabletop/net.js`) use the `Signaling` class from `signaling.js` too.
Check them before changing `createInvite`, `applyAnswer`, `answerInvite`, `resetPeer`,
`checkAfterResume` or the names of the `statechange` events, which the games show to players.

Every import and script tag of FileDrop carries the same `?v=N`. Raise N in all of them with every change:
GitHub Pages lets browsers cache files for ten minutes, and old and new modules do not work together.
N is separate from the protocol version that the pages send each other.

## Pairing

| link | carries |
|---|---|
| `/fd?b=<time>#o=<code>` | the invite. `&q=1` asks the page that opens it to show its reply as a QR code |
| `/fd?b=<time>#a=<code>&i=<tag>` | the reply. `tag` is a hash of the invite it answers |

`<code>` holds what the other browser needs to connect, including this one's network addresses. `<time>`
only makes each link unique, so that no cached page is used.

- The invite is made when the page opens. Until someone copies, shares or selects it, or shows its QR
  code, it is replaced every 60 s, because addresses go stale.
- To learn its public address, the browser asks a STUN server (Google's or Cloudflare's). The code is
  ready 250 ms after that address arrives, or after 3 s without one.
- A reply with another invite's tag is refused, because applying it would use up the pending invite.
- A reply link opened in the inviting browser passes the reply to the tab that made the invite: by
  BroadcastChannel, and through `localStorage` for a tab that is frozen in the background.
- While a page waits for the other one, it passes the other side's addresses to `addIceCandidate()` again
  whenever the browser has stopped trying, each with a new `foundation` (browsers ignore an exact copy).
  Chromium stops about 15 s after the reply is made. Home routers let packets in only from addresses
  their own side is sending to, so without this a reply opened later would never connect. The replying
  side keeps on for 15 minutes from making the reply, the inviting side for 3 minutes from opening it.
  Then the page says that there is no connection and offers a new link.

Two networks that both block direct connections cannot be paired, because there is no relay (TURN) to
pass the data along.

## Interfaces

`new Sender(channel)` sends with `send(files)`, which resolves to `{ id, status, reason }`.
`new Receiver(channel)` calls `onOffer((offer, accept, decline))`, and `accept(sink)` starts the transfer.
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
  async closeFile(handle) -> { blob }   // null when the file is already on disk
  async finish()
  async abort()                 // throw away unfinished files
}
```

Files are opened one at a time, when their turn comes. An empty file is opened and closed.

## Messages

Control messages are JSON strings. `HELLO` goes both ways as soon as the channel opens; if none
arrives within 5 s, or its `v` differs, the page asks for a reload on both sides.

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
offset 40  payload             chunkSize bytes (128 KB), fewer at the end of a file
```

The hash catches damage and programming errors. Encryption and protection against tampering come from WebRTC (DTLS).

## Transfer

The receiver keeps one position `(fid, index)`: everything before it is stored. Chunks are hashed in
parallel and stored in order.

- A chunk before the position is ignored. A chunk after it, or one that fails its hash, makes the
  receiver send `ACCEPT` with its position, and the sender goes back there. The receiver asks once and
  then waits for that chunk. If the chunk itself keeps failing its hash, the transfer stops after five
  requests.
- **After a lost connection** both pages keep their state in memory, so a reload loses it. The two
  people pair the same pages again with a new link. On the new channel the sender repeats its
  offer with `resume: true`; the receiver recognises the `id` and answers with its position, or with
  `DONE` if only that message was lost. Nobody is asked to accept again.

### Send limit

The sender limits the bytes that have been sent and not acknowledged with an `ACK`. The limit starts at
256 KB. It then becomes 1.3 times what the link delivers in one round trip, measured from the `ACK`s,
within 256 KB and 16 MB. A slow disk on the receiving side holds the sender back in the same way.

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
disk as the bytes arrive, through the File System Access API. `safePath` in `storage.js` keeps received
names inside the chosen folder.
