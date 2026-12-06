# Bluesky List Check

https://austegard.com/bsky/list-check/

Finds every Bluesky list and starter pack an account is on and confirms each one from the record in the list
owner's own repository. Given one list or starter pack as well, it answers whether the account is on that one,
including older memberships the index behind the full scan has missed. No sign-in; everything runs in the tab.

## How membership works

Adding someone to a list writes an `app.bsky.graph.listitem` record into the list owner's repository, with
`subject` (the member's DID) and `list` (the list's AT-URI). A starter pack (`app.bsky.graph.starterpack`)
points at one list, normally of purpose `referencelist`. A moderation list (`modlist`) is a list whose
subscribers mute or block its members. Bluesky has no endpoint that answers "which lists is this account on",
and its app shows only the lists you made.

## Full scan

1. [Constellation](https://constellation.microcosm.blue/) `/links` lists every listitem whose `.subject` is
   the account, 100 at a time, newest first. The page checks 300 per click.
2. Each listitem is read with `com.atproto.repo.getRecord` from the owner's PDS (found through plc.directory, or
   `/.well-known/did.json` for `did:web`). If the PDS gives no usable answer, the page reads it from the
   [Slingshot](https://slingshot.microcosm.blue/) record cache and says so on the row.
3. The AppView's `app.bsky.graph.getList` gives each list's name, purpose, owner and size. For curated and
   reference lists, Constellation is asked for starter packs whose `.list` is that list, and
   `app.bsky.graph.getStarterPack` gives each pack's name and how many people joined through it.
4. The account's own `app.bsky.graph.referencelistoptout` records (one per starter pack it opted out of) are
   read from its PDS, and matching packs are flagged.

Rows are grouped as starter packs, curated lists, moderation lists, reference lists with no pack, and
"Not in effect": the list was deleted (a listitem left behind does nothing), the AppView no longer serves the
list though its record exists (takedown or a suspended owner), the owner's repository is gone, the owner deleted
the listitem after Constellation saw it, or neither the PDS nor Slingshot could be read.

## One list or starter pack

Paste a bsky.app list or starter pack link, a go.bsky.app short link, or an at:// URI. The page asks Constellation
only for listitems in the list owner's repository (its `did` filter), reads them, and, if none points at the
list, reads the list's members from the AppView (up to 10,000). A hit there is confirmed by reading its listitem
record from the owner's PDS.

The second step is there because Constellation's coverage of older records has gaps. Checked 2026-12-06: it had
no listitem for qntm.org in pfrazee.com's 2024 starter pack "Tech Folks", and no links to that list at all,
though the AppView lists qntm.org as a member and the record is on pfrazee.com's PDS. So the full scan can miss
lists from before mid-2025; the one-list check does not.

## Tested

2026-12-06, headless Chromium: austegard.com (65 listitems: 60 lists in effect, one list hidden by the AppView,
one deleted, one owner gone, one PDS unreachable), jay.bsky.team (first 300 of 6,589 in 38 s: 147 starter packs,
89 not in effect, 70 of them from deleted accounts), and the one-list check for qntm.org and austegard.com
against "Tech Folks" (yes, found through the AppView; no, after reading all 47 members).

Logging to the GPU bridge is opt-in with `?log=1` (`/experiments/gpu-bridge/web/relay.js`). `build.json` makes a
cached copy of an older build reload itself once.
