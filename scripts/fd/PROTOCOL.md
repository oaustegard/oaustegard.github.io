# FileDrop protocol, version 3

How FileDrop (`fd.html`, served at `/fd`) pairs two browsers and moves files between them over one WebRTC data channel. The
pages find each other through a small lobby server. The files never pass through a server.
Two test suites check what is written here:

```
node --test scripts/fd/tests/*.test.mjs     # the modules
npx playwright test tests/fd.spec.js        # two pages in a real browser
```

A third check needs Linux and root, so it does not run by itself: `scripts/fd/tests/lab/phone.mjs` puts the two browsers behind
simulated home routers and suspends one of them, as a phone does. Run it before a change to `meeting.js` or `signaling.js` goes out.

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
stores nothing. The Tilt Rally game uses it too. `meeting.js` derives two things from the secret with SHA-256: the
name of the room, and an AES-GCM key. The lobby sees the room name and `{ t: 'fd', to, x }`, where `x` is
an encrypted message:

| message | meaning |
|---|---|
| `here { who, device, up }` | sent on entering the room, when the direct connection is lost, after a failed attempt, and as an answer. `who` is the page (kept through a reload), `device` the browser, `up` the page it is connected to |
| `offer { n, sdp, who, device }`, `answer { n, sdp }`, `addr { n, c }` | the WebRTC descriptions and addresses of attempt `n`. Addresses follow as the browser finds them |
| `busy` | this page is connected to someone else |

- Of two pages that hear each other, the one with the higher lobby id makes the offer. It does not matter who made
  the link, so the person who sent it can also tap it to get back to FileDrop.
- An attempt that has not connected after 12 s is replaced by a new one, with growing pauses. After the
  second the page says that the network may block direct connections, and goes on trying.
- The pages stay in the room while they are connected. When the connection is lost, both say `here`
  and make a new one, and the transfer goes on.
- **Phones.** iOS suspends the browser when someone switches to another app, for example to send the link, and
  its network connections are gone for good while the page still reports them as open. When the page is on screen
  again it sends a `PING` over the data channel. Without a sign of life within 3 s it enters the room again and pairs anew.
- A room connects two pages. A third gets `busy`, and its turn when one of them leaves. A tab of the same browser
  gives way to another device, unless files are moving. When the connection is lost in the middle of a transfer, the place
  is kept for the same `device` for 2 minutes. `keeps` in `here` and `offer` names that device, and a page on it takes such a
  partner before any other, also when it has just been reloaded and knows nothing about the transfer.
- Unfinished and queued files are never offered to another `device` than the one they were chosen for. They stop with a message.
- `who` has to be unique. A duplicated tab starts with a copy of the `sessionStorage`, so each page holds a Web Lock
  named after its `who`, and a page that finds the lock taken gets a new `who` and a new link.
- The page that made the link keeps the secret in `sessionStorage`, and the page that opened it keeps it in its address.
  Both find each other again after a reload, but an unfinished transfer is lost.

### By hand

When the lobby does not answer within 5 s, or the page was opened as `/fd#nolobby`, the page makes an invite link instead, and the page that opens it makes a
reply link to send back. When the first person opens the reply, the data channel opens. The poker and mahjong games pair this way too.
`<code>` holds what the other browser needs to connect, including the network addresses of the browser that made it.

- Until someone copies, shares or selects the invite, or shows its QR code, it is replaced every 60 s, because
  addresses go stale.
- To learn its public address, the browser asks a STUN server (Google's or Cloudflare's). The code is
  ready 250 ms after that address arrives, or after 3 s without one.
- A reply with another invite's tag is refused, because applying it would use up the pending invite.
- A reply link opened in the inviting browser passes the reply to the tab that made the invite: by
  BroadcastChannel, and through `localStorage` for a tab that is frozen in the background.
- Chromium stops trying to connect about 15 s after the reply is made. Home routers let packets in only
  from addresses their own side is sending to, so a reply opened later would never connect. The page
  therefore restarts the attempt: it passes the other side's addresses to `addIceCandidate()` again, each
  with a new `foundation` (the candidate's id), because browsers ignore an exact copy.
- The replying page keeps trying for 15 minutes after it made the reply, and the inviting page for 3
  minutes after it received the reply. Then the page says that there is no connection and offers a new link.
- Pairing by hand cannot survive iOS suspending either page, because the addresses in the links are then dead. The
  lobby exists for that reason.

Some networks block direct connections. Those cannot be paired either way, because there is no relay (TURN) to
pass the files along.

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
