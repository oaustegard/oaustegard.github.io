# Post Search

Search every post on the austegard.com Bluesky account, including the Twitter archive (2009–2022) and the
Mastodon archive (2022–2024) that were re-posted into it with their original dates. Each archived post starts
with `🐦 Archive:` or `🐘 Archive:`, which is how the page labels a post's source; a reply inherits the label
of the post that starts its thread. Live at <https://austegard.com/bsky/post-search/>.

## Using it

- **Search as you type.** Results come from two rankings merged by reciprocal rank fusion (k = 60, top 300 of
  each). The text ranking is BM25 over the post text and needs every query word (the word still being typed
  counts as a prefix). The second ranking is BM25 over the posts' SparseUp terms (below), which also finds posts
  that never use the word but are about it. `"phrases"` and `-word` filter both. `?q=` links answer from the
  snapshot the moment it loads, with nothing else to download.
- **Badges and terms.** Each result says which ranking found it (text, SparseUp terms, or both), and shows the
  SparseUp terms it matched, in italics when they are not query words.
- **Hybrid.** The checkbox (or `?hybrid=1`) downloads the SparseUp model (151 MB, kept by the browser after the
  first time) and runs it on the GPU, so the query is expanded too, not only the posts: "machine learning hype"
  also matches "ml", "training" and "intelligence", with learned weights. That ranking replaces the SparseUp-terms one. It needs
  WebGPU; without it the checkbox is disabled.
- **Timeline.** Bars count the matching posts per month, coloured by source (Twitter, Mastodon, Bluesky). Drag
  across them or move the two handles to keep only a date range; "clear dates" (or a double-click) undoes it.
  The bars keep showing matches outside the range, so it can be widened again.
- **Entities.** A post's people, organizations, AI models, software, programming languages, products, places
  and events show under it, and the ones most mentioned across the results appear above the list. Clicking one
  keeps only the posts that mention it; with no query they are listed by date, so oldest first shows when a
  name first appears.
- **Parameters.** `q` query · `hybrid=1` · `sort=rel|new|old` (default `rel`, relevance) ·
  `src=all|bluesky|mastodon|twitter` (default `all`) · `e=<name>` entity filter, repeatable, all must match;
  a name, an alias or one sense (`haiku#1`) · `from=`/`to=` date range, `YYYY` or `YYYY-MM`, inclusive ·
  `data=<url>` a snapshot file to load instead of the published one.

## How it is built

- **Snapshot.** Every day at 06:17 UTC `.github/workflows/refresh-post-search.yml` runs
  `scripts/post-search/build.py`. It lists every post in the account's repository on its Personal Data Server
  (the server Bluesky stores the account on) and writes `post-search.bin` to the branch
  `bsky-post-search-data`, which the page reads from `raw.githubusercontent.com`. Posts written since the
  snapshot are fetched by the page straight from that server.
- **SparseUp terms.** For each post the file holds its
  [SparseUp v2](https://huggingface.co/Linkup-Platform/linkup-sparseup-embed-v2) vector: SparseUp is a
  learned sparse retrieval model, and a vector is up to 128 of the vocabulary terms it weights most for the
  post, some of them words the post never uses. A post already in the previous snapshot (same record content
  id, or cid) keeps its vector, so a daily run encodes only new posts, on the runner's CPU.
  `scripts/post-search/sparseup_ref.py` loads the model's weights into transformers' standard ModernBERT class,
  so the custom Python in the model's Hugging Face repo never runs in the workflow.
- **File format.** `b"PSN1"`, a little-endian u32 header length, a JSON header (build time, account, model
  revisions, entity label names and each section's offset and length after the header), then four gzip
  sections. `posts`: one JSON array per post, newest first, `[rkey, createdAt, text, source, parent, facets,
  embed, cid, GLiNER entities]`. `vecs`: u32 offsets (n + 1), then u16 term ids, u8 weights and one f32 scale
  per post; post i's terms are `ids[off[i]:off[i+1]]` and a term's weight is its u8 value times the post's
  scale. Term ids are the model's vocabulary ids after its built-in fold, which maps case and spacing variants
  of a word to one id. `vocab`: each lowercased word to the term ids the posts use, for the SparseUp-terms
  ranking. `senses`: the corrected entities (below). Everything is in one file so the 5-minute cache of
  `raw.githubusercontent.com` can never hand the page posts from one build and vectors from another.
- **Entities.** The build tags new posts with
  [GLiNER](https://huggingface.co/knowledgator/gliner-bi-base-v2.0) (threshold 0.5) for the eight types above.
  GLiNER judges each mention on its own and is consistently wrong about some names: it calls "Claude" a person
  in two posts out of three. `scripts/post-search/entities.py` then decides per name, from all the posts that
  mention it:
  1. A name with at least 5 posts is clustered on its posts' SparseUp vectors, with the name's own terms
     removed (cosine distance, average linkage). A split into 2 or 3 senses is kept only at silhouette 0.1 or
     more with at least 3 posts in each; senses are keyed `name#0`, `name#1`, largest first. Every other name
     is one sense, keyed by the name.
  2. Each sense gets the label with the best 0.5 × context similarity + 0.5 × GLiNER's share of votes for it
     within the sense. Context similarity compares the sense's average vector with a one-line description of
     each label encoded with SparseUp, rescaled so the mean label scores 0 and the best 1.
  3. `scripts/post-search/entities.json` overrides steps 1 and 2:
     `{"aliases": {"gpt4": {"name": "GPT-4", "label": "AI model"}}, "drop": ["browser"], "senses": {"haiku#1": {"name": "Haiku", "label": "AI model"}}}`.
     An alias merges a spelling into a canonical name and sets that name's label (an alias equal to its own
     name only sets the label); `drop` lists words that are not names; `senses` sets one sense's name and label.

  The workflow also publishes `entities-review.json` on the data branch: the senses `entities.json` does not
  cover yet, each with five sample posts. `scripts/post-search/adjudicate.py` sends them in batches of 20 to
  Claude Haiku through the Claude Code CLI (`claude -p`), so it runs where that CLI is signed in, such as a
  Claude Code session, and not in Actions, which has no Anthropic key. It merges Haiku's answers into
  `entities.json` without touching existing entries, and `--commit` pushes it; set `GIT_AUTHOR_NAME`,
  `GIT_AUTHOR_EMAIL` and the committer pair for the commit's author. A scheduled session runs it every Monday.

  `scripts/post-search/eval_entities.py` scores the labels against `entity-eval.json`, 100 mentions (60 of
  Claude, Opus, Gemini, Muninn, Sonnet and Haiku, 40 others) labelled by reading each post: GLiNER alone gets
  43 right (14 of the 60 ambiguous), steps 1–2 get 85 (60 of 60), and with Haiku's 431 entries 88; most of the
  remaining misses are names mentioned in a single post, which the review list (2 posts or more) never shows.
- **In-browser encoder.** `sparseup/` is the WebGPU implementation of SparseUp that Hybrid runs, copied from
  [oaustegard/experiments](https://github.com/oaustegard/experiments) (`sparseup-v2/pack/web` and `_lib/wgsl`,
  commit noted at the top of each file), plus an `opts.fetch` hook in `sparseup.js` for the cached download.
  `timeline.js` draws the timeline with WebGPU, or Canvas 2D where WebGPU is missing.

## Running it locally

Serve the site root (`python3 -m http.server 8790`) and open `/bsky/post-search/`. To build a snapshot by hand:
`pip install torch numpy transformers safetensors huggingface_hub gliner==0.2.30 scipy scikit-learn`, then
`python3 scripts/post-search/build.py <dir>` (no credentials needed; `--did` picks another account). The first
run takes about 0.2 s per post on four CPU cores. Put `<dir>` under the served root and open the page with
`?data=/<dir>/post-search.bin`.
