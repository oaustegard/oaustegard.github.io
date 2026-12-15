# site-search corpus builder

`corpus.py` builds the corpus for the unified austegard.com search (`/search/`): pages of austegard.com,
articles of muninn.austegard.com and the markdown of the public, non-fork `oaustegard` repos, cut into
chunks of at most 350 tokens. Tokens are counted with the tokenizer of
[Shimmer](https://huggingface.co/minishlab/shimmer), the sparse lookup-table retrieval model the search index
is built with, so a chunk never exceeds what the index encodes. It writes `corpus.jsonl.gz` (one chunk per line)
and `docs.json` (one entry per document, next to `--out`); the index builder in this folder reads both.
Requires Python 3.10+, `beautifulsoup4` and `model2vec[sparse]` (which brings `tokenizers`).
A "district" below is a section of austegard.com (`biking`, `bsky`, `games`, ...), as listed in
`data/tool-notes.json`.

```
pip install beautifulsoup4 "model2vec[sparse]>=0.12.1"
python3 scripts/site-search/corpus.py --sites --github-api --out build/corpus.jsonl.gz
```

## Stages

Pick any; each one adds its documents to the same output.

| flag | source |
|---|---|
| `--austegard` | austegard.com: every HTML page in `/sitemap.xml` except the 404 page, `_`-prefixed templates, `noindex` pages and meta-refresh stubs. Metadata from `/data/tools.json` (title, blurb, district, kind, added) joined by path; the paired `<name>_README.md` is appended to a tool page. Also every page in `/experiments/sitemap.xml` (the experiments repo's Pages site, which the user site's sitemap does not cover), titled from `/experiments/pages.json` and indexed as kind `experiment`; skipped with a note if either file is missing. |
| `--muninn` | muninn.austegard.com: pages linked from `/blog/`, `/perch/`, `/scratch/`, `/references/`, plus `/resume.html` and any page an austegard.com stub moved there. Article text only; date from `article:published_time`, a `<time>` element or the URL. |
| `--sites` | both of the above |
| `--github-api` | repos, as CI runs it: `GET /users/oaustegard/repos?type=owner&per_page=100` with `GITHUB_TOKEN`, keep `fork == false` and `private == false`, drop `muninn.austegard.com` (crawled as a site; `oaustegard.github.io`, the source of austegard.com, is kept, see below), clone each `--depth 1 --filter=blob:none --no-checkout`, `sparse-checkout set --no-cone '*.md'`, checkout. Four clones at a time. |
| `--repos-dir DIR` | repos from clones already in `DIR/<name>/` (for environments that cannot call the GitHub API, such as a sandboxed agent session). Metadata from `--repo-meta FILE`, default `DIR/repo-meta.json`: a JSON list or dict of API-style repo objects, or a repo-index table whose F and P columns mark forks and private repos. A directory with no entry is skipped, so a private repo never slips in. |

Markdown rules (both repo modes): a repo's `*.md` files under 200 KB are indexed, its shallowest 1,500 at most.
Left out are paths through a directory named `data`, `results`, `cache`, `vendor`, `node_modules`, `third_party`,
`fixtures`, `.github` or one of the experiment working folders listed in `MD_SKIP_DIRS` (`runs`, `drafts`,
`prompts`, ...); files more than three path segments deep, except `README.md`, `RESULTS.md` and `REPORT.md`; and
`LICENSE`, `LICENCE` and `CODE_OF_CONDUCT` files.

`oaustegard.github.io` is the source repo of austegard.com, so part of its markdown is already in the index through
`--austegard`. Its `<name>_README.md` files, the ones `--austegard` appends to the tool page beside them, are left
out of the repo stage. A `README.md` inside a tool's directory (`bsky/list-check/README.md`) is attached to no
page, so the repo stage indexes it, as a GitHub result with source `repo` and a `github.com/.../blob/...` URL.

## CI

```yaml
- uses: actions/setup-python@v5
  with: { python-version: "3.12" }
- uses: actions/cache@v4            # Shimmer's tokenizer, a few MB
  with: { path: ~/.cache/huggingface, key: shimmer-tokenizer }
- run: pip install beautifulsoup4 "model2vec[sparse]>=0.12.1"
- run: python3 scripts/site-search/corpus.py --sites --github-api --out build/corpus.jsonl.gz
  env:
    GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

About 550 page requests (never more than 4 at once, with a descriptive User-Agent, `robots.txt` honoured,
retries with exponential backoff and `Retry-After`) and one sparse clone per repo: roughly a minute.
Exit status: `0` written; `2` a stage failed (repo listing, sitemap, or more than `--max-fail-rate`, default
2%, of its fetches) and **nothing was written**, so a partial crawl never replaces a good corpus; `3` a chunk
over the cap (a bug).

Development: `--cache-dir DIR` keeps every HTTP response on disk so reruns do not touch the sites,
`--limit N` cuts each stage to N pages or repos, `--stats-out FILE` writes counts, skips, failures and title
sources. Tests, offline: `python3 scripts/site-search/test_corpus.py`.

## Chunks

Split on `h1`..`h3` / `#`..`###`, then pack whole paragraphs (list items, table rows and code blocks each
count as one) up to **350** WordPiece tokens of Shimmer's tokenizer, truncation off. A paragraph is cut
(by line or sentence, then by word) only when it alone exceeds the cap. Chunks under **12** tokens and
chunks whose text already occurred earlier in the corpus (exact match, first kept) are dropped. Markdown
and HTML syntax are removed; link targets go, link text, code and identifiers stay (`__init__`,
`snake_case`, `*args`); bare URLs shrink to host and path. `tokens` counts `text` only, not the heading.

A page's description (tools.json blurb, meta description, a skill's front-matter description) opens the
document unless the body already says it. A document with no chunk of 12 tokens falls back to
title plus description; one with nothing is left out of both files.

### corpus.jsonl.gz record

`chunk_id` (`<doc_id>:<nnn>`), `doc_id`, `url`, `title`, `heading` (h1..h3 path joined with ` › `, `""`
before the first heading; a leading heading equal to the title is omitted), `text` (paragraphs separated by
a blank line), `source` (`austegard.com`, `muninn`, `repo`), `section` (district; `blog`, `perch`,
`scratch`, `references`, `resume`; repo name), `kind` (`tool`, `post`, `readme`, `doc`, `experiment`,
`skill`, `page`), `date` (`YYYY-MM-DD` or `null`), `tokens`.

### docs.json entry

`doc_id`, `url`, `title`, `source`, `section`, `kind`, `date`, `description`, `n_chunks`, plus
`tool_kind` (the tools.json kind: tool, toy, game, demo, viewer, probe, essay), `readme` (the README URL
appended) for tool pages and `repo` (`name`, `description`, `topics`, `language`, `archived`,
`default_branch`, `pushed_at`) and `path` for repo files.

`doc_id` is the first 12 hex digits of `sha1(url)`. `austegard.com/x/index.html` is stored as
`austegard.com/x/`, the form the site links. Repo URLs are
`https://github.com/oaustegard/<repo>/blob/<default_branch>/<path>`, so a renamed default branch changes
the ids of that repo's documents. Titles: tools.json, then `og:title`, `<title>`, `h1`; for markdown the
front-matter title, first `h1`, else the file name. Titles that several files of a repo share get their
directory in front.
