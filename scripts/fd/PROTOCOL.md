# FileDrop transfer protocol v3

How `/fd` pairs two browsers and moves files between them over one WebRTC data channel. There is
no signaling server and no relay: two people carry the connection details in links.
`scripts/fd/tests/*.test.mjs` and `tests/fd.spec.js` check what is written here.

## Modules

```
signaling.js    the WebRTC connection: invites, replies, retries. Yields an open channel.
sdp-codec.js    SDP <-> compact code (about 85 bytes with one address)
rtc-channel.js  RTCDataChannel -> ChannelAdapter
transfer.js     Sender and Receiver. No DOM, WebRTC or file system.
storage.js      where received bytes go: MemorySink, FsaSink
app.js          the page
```

`scripts/tabletop/net.js` also pairs through `Signaling`, for the poker and mahjong tables. It calls
`createInvite`, `applyAnswer`, `answerInvite`, `resetPeer` and `checkAfterResume`, and shows the names of
the `statechange` kinds to players.

In FileDrop, every import and script tag carries the same `?v=N`. Raise it in all of them with every change:
GitHub Pages lets browsers cache files for ten minutes, and mixed versions do not work together.

## Pairing

| link | carries |
|---|---|
| `/fd?b=<time>#o=<code>` | the invite. `&q=1` asks the page that opens it to show its reply as a QR code |
| `/fd?b=<time>#a=<code>&i=<tag>` | the reply. `tag` is a hash of the invite it answers |

- The invite is made when the page opens and replaced every 60 s until it is copied, shared or shown.
- A code is ready 250 ms after a public address turned up, or after 3 s at most.
- A reply with another invite's tag is refused, because applying it would use up the pending invite.
- A reply link opened in the inviting browser passes the reply to the tab that made the invite: by
  BroadcastChannel, and through `localStorage` for a tab that is frozen in the background.
- **Slow replies.** The replying browser starts trying as soon as it has answered, and Chromium stops
  after about 15 s. The routers in between then drop the inviter's packets, so a reply opened later
  would never connect. While waiting, a page hands the other side's addresses to its connection
  again, each with a new `foundation` (browsers ignore an exact copy). The replying side does this
  for 15 minutes and the inviting side for 3.

There is no TURN relay, so two networks that both block direct connections cannot be paired.

## Interfaces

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

Files are opened one at a time, when their first byte arrives.

## Messages

Control messages are JSON strings. `HELLO` goes both ways as soon as the channel opens; if none
arrives within 5 s, or its `v` differs, the page asks for a reload on both sides.

| from | message | meaning |
|---|---|---|
| both | `HELLO { v }` | the version this page speaks |
| sender | `OFFER { v, id, resume, totalSize, chunkSize, nfiles, files }` | the collection, with the first part of its file list |
| sender | `FILES { id, files }` | more of the list. No message holds more than about 40,000 characters of it |
| receiver | `ACCEPT { id, fid, index }` | send from this chunk on. Also sent mid-transfer, to go back |
| receiver | `DECLINE { id }` | |
| receiver | `ACK { id, bytes }` | bytes checked and handed to the sink so far, after every 128 KB |
| receiver | `DONE { id }` | everything is stored |
| both | `ABORT { id, from, reason }` | |

An entry in `files` is `{ fid, name, size, mime }`, where `name` can contain folders. `id` is a hash of
names, sizes and dates, so offering does not require reading the files.

A chunk is one binary message:

```
offset 0   u8   kind = 2       (v2 used 0 and 1)
offset 1   u8   unused
offset 2   u16  fid            little-endian
offset 4   u32  index          little-endian
offset 8   32 bytes            SHA-256 of the payload
offset 40  payload             chunkSize bytes (128 KB), fewer at the end of a file
```

The hash travels with its chunk, so the first byte leaves as soon as the offer is accepted. It catches
damage and programming errors. Encryption and protection against tampering come from WebRTC (DTLS).

## Transfer

The receiver keeps one position `(fid, index)`: everything before it is stored. Chunks are hashed in
parallel and stored in order.

- A chunk before the position is ignored. A chunk after it, or one that fails its hash, makes the
  receiver send `ACCEPT` with its position, once, and the sender goes back there. The
  transfer stops when the same chunk still fails after going back five times.
- **After a lost connection** both ends keep their state. On the new channel the sender repeats its
  offer with `resume: true`; the receiver recognises the `id` and answers with its position, or with
  `DONE` if only that message was lost. Nobody is asked to accept again.

### Send limit

The sender limits the bytes that have been sent and not acknowledged. The limit starts at 256 KB. Each
measured round trip then sets it to 1.3 times what the link delivers in its shortest round trip,
between 256 KB and 16 MB. This also holds the sender back when the receiver's disk is slow.

The low start matters. Chromium sends whatever it is given as fast as it can; the burst overflows a
queue along the way, and its congestion control then recovers by about one packet per round trip.
Measured with a simulated link (100 Mbit/s, 40 ms round trip, 512 KB queue): 1 MB at the start gave
60 KB/s, 256 KB gave 10 MB/s. A factor of 1.5 or 2 in place of 1.3 brought the losses back on some links.

## Saving

A single file up to 256 MB goes to the browser's downloads. Larger files and folders are written to disk
as they arrive where the browser has the File System Access API (Chrome and Edge). Elsewhere files are
collected in Blobs and downloaded when complete. `safePath` keeps received names inside the chosen folder.

## Changes from v2

v2 hashed every file before offering it, numbered files with one byte (a 257th file broke the transfer),
used chunks above WebRTC's message limit for files over 768 MB, and lost its place when the connection
dropped with a full buffer or when a second collection was sent. It could also pair by sound; that is
gone from FileDrop, and the modem lives on at `/modem`.
