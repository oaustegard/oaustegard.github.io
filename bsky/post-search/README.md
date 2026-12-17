# Post Search

Search every post on the austegard.com Bluesky account, including the Twitter archive (2009–2022) and the
Mastodon archive (2022–2024) that were re-posted into it with their original dates. Each archived post starts
with `🐦 Archive:` or `🐘 Archive:`, which is how the build tells a post's source; a reply inherits the source
of the post that starts its thread. It can also search the posts by others that the account has liked and, after you sign in with
Bluesky, the posts you have saved (any account can sign in; the saved posts are the signed-in account's own). Live at <https://austegard.com/bsky/post-search/>.

## Using it

- **Search as you type.** Results merge two rankings. The text ranking is BM25 over the post text and needs
  every query word (the word still being typed counts as a prefix). The term ranking splits the query
  with the tokenizer of SparseUp, a learned sparse retrieval model, and adds up the weights a post has on those
  tokens among the up to 128 vocabulary terms SparseUp stored for it. It also finds posts that never use the
  word but are about it (`@elonmusk` and "Elon" posts for "musk"). The tokenizer (3.6 MB, cached) loads in the
  background, and the text ranking answers alone until it has. The tokenizer breaks some words into pieces
  ("musk" into "mus" and "k", although "Musk" is one token). Such a word uses the term that the daily snapshot of the posts (below) lists
  for it when there is one. When there is none ("bluesky" is "blues" and "ky"), its pieces add to a post's score,
  but they bring a post into the results only if it has all of them or matches another query word; a
  mistyped word would otherwise return hundreds of posts through pieces like "q" and "z". When no post uses the words, the summary says so. `"phrases"` must appear
  exactly, `+word` must appear and `-word` must not (whole words after plural stemming, in the text, image alt
  text or link card); all three filter both rankings. `?q=` links answer from the snapshot as soon as it loads.
- **Mine, liked, saved.** Three checkboxes choose which posts are searched (`in=mine,likes,saved`; `liked` is
  accepted for `likes`): the account's own posts (on by default), the posts by others the account has liked, and
  the posts that whoever signs in has saved on Bluesky (bookmarks). At least one box stays checked. Liked posts are
  in the snapshot with their SparseUp terms, entities and topic coordinates; likes made since the snapshot are read
  from the account's server and the posts from Bluesky's public API (`public.api.bsky.app`, the AppView). Saved
  posts are private, so checking the box asks for a Bluesky sign-in through `../atproto-oauth.js`, the OAuth client
  the sign-in pages under `/bsky/` share (it asks for `rpc:app.bsky.bookmark.getBookmarks?aud=*`). The page then
  reads them with `app.bsky.bookmark.getBookmarks` and keeps them only in the page: the text ranking at once,
  SparseUp terms once Hybrid (below) has encoded them, and no entities or topic. A sign-in from another `/bsky/`
  page may lack that permission; the page then asks to sign in again. A post by someone else shows its author and
  a liked or saved badge. Topics are clustered over the boxes checked, so liked posts shape them only while they
  are searched.
- **Badges and terms.** Each result says which ranking found it (text, SparseUp terms or both; with Hybrid on,
  BM25, SparseUp or both), and shows the SparseUp terms it matched, in italics when they are not query words.
- **Hybrid.** The checkbox (or `?hybrid=1`) downloads the SparseUp model (151 MB, int8, from
  `model-packs.austegard.workers.dev`, kept in Cache Storage) and runs it on the GPU, so the query is expanded
  too, not only the posts: "machine learning hype" also matches "ml", "training" and "intelligence". Each
  post is scored by how well its SparseUp terms match the expanded query, and results are ordered by that score
  with no text ranking mixed in, so a post can be found by meaning when it shares no word with the query. The
  badge shows whether the text ranking found the post as well, and quotes, `+word` and `-word` filter these
  results too. It needs WebGPU; without it the checkbox is disabled.
- **Timeline.** Bars count the matching posts per month, coloured by source (Twitter, Mastodon, Bluesky). Drag
  across them or move the two handles to keep only a date range; drag inside the range, or use ←/→ (Shift: a
  year), to slide it, ▶ play sweeps it to the end, and "clear dates" (or a double-click) undoes it.
  The bars keep showing matches outside the range, so it can be widened again.
- **Topics over time.** The posts are clustered into topics (6–40, slider, `k=`), and a streamgraph shows each
  topic's share of the current matches per month (smoothed over five months). With a date window set, a list
  ranks the topics inside it and marks those at 1.5× or more (▲) or 0.67× or less (▼) of their share over the
  whole span. Clicking a band or a row keeps only that topic's posts (`topic=`).
- **Entities.** A post's named people, organizations, AI models, software, programming languages, products,
  places and events (the eight entity types) show under it, and the ones most mentioned across the results
  appear above the list. Clicking one keeps only the posts that mention it; with no query they are listed by
  date, so oldest first shows when a name first appears.
- **Parameters.** `q` query · `in=mine,likes,saved` which posts, any of the three (default `mine`) · `hybrid=1` · `sort=rel|new|old` (default `rel`, relevance) ·
  `src=all|bluesky|mastodon|twitter` (default `all`) · `e=<name>` entity filter, repeatable, all must match: a
  name, another spelling of it, or one sense of a name (`haiku#1`, see Entities below) · `from=`/`to=` date
  range, `YYYY` or `YYYY-MM`, inclusive · `data=<url>` a snapshot file to load instead of the published one.

## How it is built

- **Snapshot.** Every day at 06:17 UTC `.github/workflows/refresh-post-search.yml` runs
  `scripts/post-search/build.py`. It lists every post in the account's repository on its Personal Data Server
  (the server Bluesky stores the account on), and every post the account has liked, and writes `post-search.bin`,
  about 7 MB, to the branch
  `bsky-post-search-data`, which the page reads from `raw.githubusercontent.com`. Posts written since the
  snapshot are fetched by the page straight from that server.
- **Liked posts.** The build lists the account's `app.bsky.feed.like` records and fetches the posts from the
  public AppView (`app.bsky.feed.getPosts`, 25 at a time) on every run, so a deleted post leaves the snapshot the
  next day. It leaves out the account's own posts (already there) and posts by authors labelled
  `!no-unauthenticated`, who asked not to be shown to logged-out viewers. A liked post's vector and tags are kept
  by record content id like the posts', its entities are resolved together with the posts' (see Entities), and its
  topic coordinates use the basis fitted on the account's own posts (see Topics).
- **Links.** The text that is indexed and encoded has its links normalised; the page shows them as written.
  Hashtag and mention links (the Mastodon archive's `mastodon.social/tags/ChatGPT`, `mastodon.social/@user`)
  become `#ChatGPT` and `@user`; links to the platforms themselves (twitter.com, t.co, x.com, mastodon.social,
  bsky.app and their media hosts) are dropped, since they say where a post was written and the source filter
  covers that; any other link becomes its domain (`nytimes.com`). Left whole, they made "mastodon" and
  "twitter" the leading topics of their eras. `normalize_links` in `build.py` and `normalizeLinks` in
  `search.js` must agree; the snapshot's `text_version` makes a build re-encode and re-tag every post when
  they change.
- **SparseUp terms.** For each post the file holds its
  [SparseUp v2](https://huggingface.co/Linkup-Platform/linkup-sparseup-embed-v2) vector: up to 128 of the
  vocabulary terms the model weights most for the post, some of them words the post never uses. SparseUp is a
  ModernBERT encoder with a sparse output head. A post already in the previous snapshot (same record content
  id, or cid) keeps its vector, so a daily run encodes only new posts, on the runner's CPU.
  `scripts/post-search/sparseup_ref.py` loads the weights into transformers' standard ModernBERT class and
  applies the sparse head itself, so the workflow never executes the custom Python that ships in the model's
  Hugging Face repo.
- **File format.** `b"PSN1"`, a little-endian u32 header length, a JSON header (build time, account, model
  revisions, entity type names and each section's offset and length after the header), then eight gzip
  sections. `posts`: one JSON array per post, newest first, `[rkey, createdAt, text, source, parent, facets,
  embed, cid, GLiNER entities]`. `vecs`: u32 offsets (n + 1), then u16 term ids, u8 weights and one f32 scale
  per post; post i's terms are `ids[off[i]:off[i+1]]` and a term's weight is its u8 value times the post's
  scale. Term ids are the model's vocabulary ids after its built-in fold, which maps case and spacing variants
  of a word to one id. `vocab`: each lowercased word to the term ids the posts use, for the labels under each result and for query
  words the tokenizer breaks into pieces.
  `lsa`: topic coordinates (below). `senses`: an object whose `posts` and `liked` lists give each post's and each
  liked post's entities after the correction described below. `liked`, `liked_vecs` and `liked_lsa`: the liked
  posts, most recently liked first, as `posts`, `vecs` and `lsa`; a liked row has the post's full `at://` uri in
  place of the rkey, its parent as a full uri, and two more fields at indexes 9 and 10: `[did, handle, display
  name]` of the author and the time of the like. Everything is in one file so the
  5-minute cache of `raw.githubusercontent.com` can never hand the page posts from one build and vectors from
  another.
- **Entities.** The build tags each post not in the previous snapshot with
  [GLiNER](https://huggingface.co/knowledgator/gliner-bi-base-v2.0), an entity-recognition model, keeping
  mentions it scores 0.5 or more. GLiNER judges each mention on its own and is consistently wrong about some
  names: it calls "Claude" a person in two posts out of three. `scripts/post-search/entities.py` then decides
  per name, from all the posts that mention it:
  1. A name with at least 5 posts is clustered on its posts' SparseUp vectors, with the name's own terms
     removed (cosine distance, average linkage). A split into 2 or 3 senses (meanings) is kept only at
     silhouette 0.1 or more with at least 3 posts in each; senses are keyed `name#0`, `name#1`, largest first.
     Every other name is one sense, keyed by the name.
  2. Each sense gets the type with the best 0.5 × context similarity + 0.5 × GLiNER's share of votes for it
     within the sense. Context similarity compares the sense's average vector with a one-line description of
     each type encoded with SparseUp, rescaled so the mean type scores 0 and the best 1.
  3. `scripts/post-search/entities.json` overrides steps 1 and 2:
     `{"aliases": {"gpt4": {"name": "GPT-4", "label": "AI model"}}, "drop": ["browser"], "senses": {"haiku#1": {"name": "Haiku", "label": "AI model"}}}`.
     An alias merges a spelling into a canonical name and sets that name's type (an alias equal to its own
     name only sets the type); `drop` lists words that are not names; `senses` sets one sense's name and type.
     The JSON calls the type `label`.

  The workflow also publishes `entities-review.json` on the data branch: up to 400 senses with 2 or more posts
  that `entities.json` does not cover yet, each with five sample posts. `scripts/post-search/adjudicate.py`
  sends them in batches of 20 to Claude Haiku through the Claude Code CLI (`claude -p`), so it runs where that
  CLI is signed in, such as a Claude Code session, and not in Actions, which has no Anthropic key. It merges
  Haiku's answers into `entities.json` without touching existing entries, and `--commit` pushes it; set
  `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME` and `GIT_COMMITTER_EMAIL` for the commit. A
  claude.ai scheduled task, "Post Search entity adjudication (weekly)", runs it in a fresh Claude Code session
  every Monday at 08:13 UTC.

  `scripts/post-search/eval_entities.py` scores the types against `scripts/post-search/entity-eval.json`: 100
  mentions labelled by reading each post, 60 of them of names GLiNER often gets wrong here (Claude, Opus,
  Gemini, Sonnet, Haiku and Muninn, the account's AI agent) and 40 others. On 2026-11-30: GLiNER's own types
  got 43 right (14 of those 60); steps 1–3 with only a starter drop list, 85 (60 of 60); after the first
  adjudication, 88. Most remaining misses are names mentioned in one post, which the review list leaves out.
- **Topics.** The build reduces each post's SparseUp vector to 100 numbers (`lsa` section): terms weighted by
  inverse document frequency, terms in fewer than 3 posts, tokenizer byte pieces and link-path words (`status`,
  `original`, `profile` ...) dropped, then truncated SVD (latent semantic analysis) and int8. k-means on the raw
  sparse vectors put most posts in one cluster, since short posts share few terms; hashing them to a dense vector
  instead gave clusters of unrelated subjects. `topics.js` runs spherical k-means on those rows in the browser,
  on WebGPU when available (4 seeded k-means++ restarts × 25 rounds, one thread per post for the assignment and one
  per centre coordinate for the update; same assignments as its JS fallback on the snapshot), numbers topics by
  size, and labels each by up to two named entities its posts mention at 3× or more their usual rate,
  then by the words (links removed) its posts use far more than posts overall. One cluster
  always gathers everyday asides and replies whose subject lives elsewhere ("worst part of the book honestly"); it
  survived dropping common terms, replies to others and poorly described posts from the clustering, so it is shown
  in grey as "no single subject" (two of its three label words conversational, such as "yeah" or "people"). Posts newer than
  the snapshot have no topic until the next build.
- **Page files.** `index.html` and `search.js` (which imports `../atproto-oauth.js` for the saved posts' sign-in) do the loading, both rankings and the rendering in the browser;
  the BM25 index is built when the page loads. `timeline.js` draws the timeline and `topics.js` the topics (both WebGPU, or Canvas 2D where
  WebGPU is missing). `build.json` holds a build id, and a page cached with an older id reloads itself.
  `sparseup/` is the WebGPU implementation of SparseUp that Hybrid runs, copied from
  [oaustegard/experiments](https://github.com/oaustegard/experiments) (`sparseup-v2/pack/web` and `_lib/wgsl`,
  commit noted at the top of each file), plus an `opts.fetch` hook in `sparseup.js` for the cached download.
  `sparseup/fold.bin` is the model's fold (token id to term id, 50,370 u16), copied out of the model pack so
  that the term ranking needs the tokenizer (`tokenizer.json` from the same model pack host as Hybrid) but
  no model.

## Running it locally

Serve the repository root (`python3 -m http.server 8790`) and open `/bsky/post-search/`. To build a snapshot by
hand: `pip install torch numpy transformers safetensors huggingface_hub gliner==0.2.30 scipy scikit-learn`, then
`python3 scripts/post-search/build.py <dir>` (no credentials needed; `--did` picks another account). It reuses
vectors and tags only from a snapshot already in `<dir>`, so a first run encodes every post, about 0.2 s per
post on four CPU cores. Put `<dir>` under the served root and open the page with
`?data=/<dir>/post-search.bin`.
