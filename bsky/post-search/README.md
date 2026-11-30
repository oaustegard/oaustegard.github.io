# Post Search

Search every post on the austegard.com Bluesky account, including the Twitter archive (2009–2022) and the
Mastodon archive (2022–2024) that were re-posted into it with their original dates. Each archived post starts
with `🐦 Archive:` or `🐘 Archive:`, which is how the page labels a post's source; a reply inherits the label
of the post that starts its thread. Live at <https://austegard.com/bsky/post-search/>.

## How it works

- **Snapshot.** Every morning `.github/workflows/refresh-post-search.yml` runs `scripts/post-search/build.py`.
  It lists every post in the account's atproto repository from its PDS and writes one file, `post-search.bin`,
  to the branch `bsky-post-search-data`, which the page reads from `raw.githubusercontent.com`. For each post
  the file holds its [SparseUp v2](https://huggingface.co/Linkup-Platform/linkup-sparseup-embed-v2) vector:
  up to 128 of the heaviest vocabulary terms the model assigns it, some of them words the post never uses. Vectors of
  posts already in the previous snapshot (matched by record cid) are reused, so a daily run encodes only new posts, on the runner's
  CPU. The model's Hugging Face repo ships custom Python; `scripts/post-search/sparseup_ref.py` instead loads
  its weights into transformers' standard ModernBERT class and applies the sparse head itself.
- **File format.** `b"PSN1"`, a u32 header length, a JSON header, then three gzip sections: `posts` (one JSON
  row per post, with its entities) and `vecs` (per post: u16 term ids, u8 weights and a per-post f32 scale that multiplies them). Term ids are the model's
  vocabulary ids after its built-in fold, which maps case and spacing variants of a word to one id. `vocab`
  maps each lowercased word to the term ids the posts use. Posts and
  vectors share one file so a cached copy of one can never be paired with a newer copy of the other.
- **Page.** `search.js` builds a BM25 index in the tab (Harman S-stemmer, a short stop list, k1 1.2, b 0.75)
  and adds posts written since the snapshot straight from the PDS. Search runs as you type: every word must
  match, the word still being typed is a prefix, `"phrases"` must match exactly and `-word` excludes.
  A second BM25 runs over the posts' SparseUp terms, with each term's weight as its frequency: query words
  are looked up in the snapshot's `vocab` section, so posts are found by their expansions without loading
  the model. The two rankings are merged by reciprocal rank fusion; `?q=` links answer at once.
- **Hybrid.** The checkbox (or `?hybrid=1`) needs WebGPU and is disabled without it. It replaces the SparseUp-terms ranking with the real query encoder: it downloads SparseUp v2
  quantized to int8 and compiled to WebGPU shaders (151 MB, from `model-packs.austegard.workers.dev`, kept in
  Cache Storage), encodes the query on the GPU, scores it against the snapshot vectors, encodes any posts newer
  than the snapshot, and merges the two rankings by reciprocal rank fusion (k = 60, top 300 of each). Each result
  says whether BM25, SparseUp or both found it, and shows the terms that matched, in italics when SparseUp
  added them.
- **Timeline.** `timeline.js` draws the current results per month, stacked by source (Twitter, Mastodon,
  Bluesky in fixed colours that the source badges share). Dragging across it or moving its two handles keeps a
  date range (`from=`/`to=` in the URL, `YYYY` or `YYYY-MM`); double-click clears it. The counts always cover
  every match, so a range can be widened again. It renders with WebGPU (one instanced quad per bar segment,
  heights easing between result sets) and with Canvas 2D where WebGPU is missing or its device is lost.
- **Entities.** The build also runs [GLiNER](https://huggingface.co/knowledgator/gliner-bi-base-v2.0) (threshold 0.5)
  over each post not already tagged in the previous snapshot, for eight types: person, organization, AI model, software, programming language, product,
  location and event. The page groups them by name (case, a leading `@`/`#` and a trailing `'s` ignored) under
  each name's most common spelling and type. A post's entities show under it, the entities most mentioned across the
  results appear above the list, and clicking one keeps only the posts that mention it. With no query the filtered posts are
  listed by date.
- **Engine.** `sparseup/` is copied from [oaustegard/experiments](https://github.com/oaustegard/experiments)
  (`sparseup-v2/pack/web` and `_lib/wgsl`, commit noted at the top of each file), plus an `opts.fetch` hook in
  `sparseup.js` for the cached download.

## Running it locally

Serve the site root (`python3 -m http.server 8790`) and open `/bsky/post-search/`. To build a snapshot by
hand: `pip install torch numpy transformers safetensors huggingface_hub gliner==0.2.30`, then
`python3 scripts/post-search/build.py <dir>` (no credentials needed; `--did` picks another account) (about 0.2 s per post on four CPU cores the first time, for both models), and
open the page with `?data=` pointing at the output, e.g. a `<dir>` under the served root:
`?data=/snap/post-search.bin`.

## Parameters

`q` query · `hybrid=1` · `sort=rel|new|old` (default `rel`, relevance) · `src=all|bluesky|mastodon|twitter`
(default `all`) · `e=<name>` entity filter, repeatable (all must match) · `from=`/`to=` date range · `data=<url>` a `PSN1` snapshot file to load instead of the published one.
