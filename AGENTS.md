# AGENTS.md: AI Agent Instructions

This document provides guidance for AI agents interacting with this repository. The information is based on an analysis of the existing codebase, structure, and workflows.

## Skills Management

To install or update Claude skills from the [claude-skills repository](https://github.com/oaustegard/claude-skills):

```bash
bash .claude/install-skills.sh
```

**To add/remove skills**: Edit the `SKILLS` array in `.claude/install-skills.sh`

## Navigating the Codebase

Static `_MAP.md` code maps are **retired** — do not generate or commit them
(the old `mapping-codebases` skill and "Update Code Maps" workflow are gone).
For structural exploration, use tree-sitter-based dynamic parsing instead
(e.g. the `tree-sitting` skill where available): parse on demand, query for
symbols/exports/references, and read only the line ranges you need.

## Environment Constraints

- **`gh` CLI is not available.** Do not attempt to use `gh` for creating PRs, viewing issues, or any other GitHub API operations. Use the UI's "Create PR" button instead.

## Dev Environment Tips

This is a plain static site published to GitHub Pages. `.github/workflows/deploy.yml` copies the repo without running Jekyll, strips the front matter from `404.html` and writes `sitemap.xml` (`scripts/sitemap.py`, which dates each page by its last commit and leaves the dates out in a clone made with `--depth`). The `Gemfile` and `_config.yml` still describe a Jekyll setup that the deploy does not use.

- **Preview**: serve the repo root with any static file server, for example `python3 -m http.server 8000`, and open `http://127.0.0.1:8000/`.
- **Regenerate listings**: `python3 scripts/build_site.py` (standard library only).

## Commands

- **Build the generated files**: `python3 scripts/build_site.py`. `--check` writes nothing and exits 1 if a generated file is stale; `--dry-run` lists what would change.
- **Preview**: `python3 -m http.server 8000` from the repo root.
- **Lint**: there is no linting configuration in this repository.

## Testing Instructions

- **Playwright Tests**: The repository includes Playwright tests for testing web tools.
  - Run tests: `npm test`
  - Run headed: `npm run test:headed`
  - Run UI mode: `npm run test:ui`
- **Page check**: `node tests/pages/run.cjs` opens every page in headless Chromium at desktop and phone size, fails on script errors, missing files and content wider than a phone, and runs the checks in `tests/pages/`. Name folders or files to run part of it (`node tests/pages/run.cjs bsky/ fd.html`).
  - A named page is matched as a **substring** of the path, not anchored: `index.html` matches every `*/index.html` on the site, 68 of them, and pulls in all their checks. Name a directory-qualified path (`web-utilities/index.html`), or use `--changed`, which checks what the last commit touched and is what CI runs. `--jobs N` sets how many pages run at once, default 4.
  - This container has no GPU, so WebGPU falls back to SwiftShader, and `--jobs 4` means four software GPU contexts at once. Any `band` page loads `weather.js`, which draws the map with WebGPU, so facet and section pages flake under parallel load as readily as the game pages (`lantern-eel`, `comet-keeper`, `tilt-invaders`): 7 of 15 facet pages failed at `--jobs 4` and 0 of 15 at `--jobs 1`. Re-run a failure alone, or with `--jobs 1`, before believing it. The fix for a page that is merely slow, not broken, is `"slow": "<reason>"` in `known.json`, which raises the budget from 20 s to 60 s: the facet pages went from 7 of 15 failing to 0 of 15 at the same `--jobs 4`. It is not enough for a page that draws every frame forever, so the games still flake despite carrying it.
  - A new page outside `blog/` needs a check file there, or a reason in `known.json`; `--uncovered` lists the ones without.
  - The Page check workflow runs it for the pages a push changes, and for every page once a week. It does not block a deploy.
- **Manual Verification**: serve the site locally and check that pages render and tools work.
- **CI/CD**: the Build site and Deploy workflows do not run automated tests; the Page check workflow does.

## Branch Preview Builds

The repository includes a **Branch Preview** workflow (`.github/workflows/branch-preview.yml`) that automatically deploys preview sites for non-main branches to **Cloudflare Pages**.

### How It Works

1. **Automatic triggers**: Deploys on pushes to any branch except `main` (and on manual `workflow_dispatch`).
2. **Single preview slot**: All previews deploy to one fixed CF Pages branch (`preview` on project `austegard`). Concurrent runs cancel in-progress, so only the most recent non-main push is live — there is no per-branch URL.
3. **URL**: The deployed URL is emitted by `wrangler` and written to the workflow's job summary (format: `https://*.pages.dev`). No PR comment is posted.

### One-Time Setup

Branch previews require two repository secrets:

- `CLOUDFLARE_API_TOKEN` — Cloudflare API token with Pages write permission
- `CLOUDFLARE_ACCOUNT_ID` — Cloudflare account ID hosting the `austegard` Pages project

Add them under Settings → Secrets and variables → Actions.

### Manual Trigger

You can also manually trigger the workflow from the Actions tab → "Branch Preview" → Run workflow.

### Verifying Preview Deployments

The workflow typically takes 40–60 seconds. Open the workflow run's job summary (or the "Deploy to Cloudflare Pages" step log) to find the exact `*.pages.dev` URL — there is no predictable branch-to-URL mapping.

## Code Style

- **Naming Conventions**:
  - HTML files for tools are typically named using `hyphen-separated-names.html`.
  - JavaScript files also follow a `hyphen-separated` convention.
- **Tool Documentation Pattern**: A key convention in this repository is the pairing of a tool's HTML file with a corresponding README file.
  - For a tool named `my-new-tool.html`, its documentation should be in `my-new-tool_README.md`.
  - This pattern is observed across all tool directories. When adding a new tool, follow this convention.

## Project Structure

The repository is organized into thematic subdirectories containing standalone web tools and pages.

- `/`: The root contains top-level pages, configuration files, and miscellaneous assets.
- `/_site/`: a build output directory, if one exists. **Do not edit files in it**; they are overwritten.
- `/ai-tools/`: Claude log viewers, a skill packager, LLM price tables and small model demos. Listed under the "Utilities" district, which carries `ai-tools` in its `dirs`; the AI & LLM square was folded in on 2026-12-29 because it was a subject rather than a kind, and a weak one — only 9 of its 19 pages were Claude work, while 17 of the Claude & Agents facet's 26 sat in other squares. The pages keep their `/ai-tools/` addresses; `/ai-tools/index.html` is gone and `404.html` redirects `/ai-tools/`.
- `/bsky/`: Tools and utilities related to the BlueSky/AT Protocol social network.
  - **bsky-core.js**: Core utilities (16 exports) - dependency for other modules
  - **bsky-quote.js**: Quote post processing
  - **bsky-search.js**: Search functionality with auto-processing
  - **bsky-thread.js**: Thread processing and display
- `/deepzoom/`: Deep-zoom viewers built on OpenSeadragon 6.1 (code wall, Bach chorale wall, Kristiania 1917 map pair, Norway property map, Ann Arbor real estate map). The first three are single self-contained files generated by the private `oaustegard/deepzoom` library, so regenerate them there rather than hand-editing the embedded data. `eiendomskart.html` and `ann-arbor-real-estate.html` are hand-written and load OpenSeadragon from jsDelivr and every map layer live from public services (Kartverket, Geonorge, the City of Ann Arbor, the State of Michigan, FEMA, USGS, OpenStreetMap, Esri, EOX); edit them directly.
- `/games/`: The "Games" district: browser games (tools with `"kind": "game"` in `data/tool-notes.json`), most of them installable PWAs in their own directory. Moved out of `/fun-and-games/` on 2026-10-30; the `MOVED` map in `404.html` redirects the old addresses, so add to it whenever a page moves.
- `/fun-and-games/` and `/biking/`: The "Toys & Gadgets" district (the directory keeps its old name so links hold): generative toys, phone gadgets, calculators and math demos. A district's `dirs` is a list, so the three biking pages stay at `/biking/` and belong to this district — the Biking district was folded in on 2026-12-29 because every one of its pages was already in the Cycling facet, which reached five more. `/biking/` has no `index.html` any more; `404.html` redirects it. New games go in `/games/`.
- **Experiments district** (no directory here): its page is `https://experiments.austegard.com/`, the index that [oaustegard/experiments](https://github.com/oaustegard/experiments) generates from its `pages.json` (`_lib/pages_site.py`) in this site's style, linking `/styles/style.css`, `/scripts/sort-list.js` and `/scripts/weather.js` from the same origin. Keep those paths and the `place-list`/`sort-ctl` markup stable, or that page breaks. The page also publishes `/experiments/pages.json`. `scripts/sync_experiments.py` copies it into `data/experiments.json`, and the Build site workflow runs it on every run and daily at 05:17 UTC. The `experiments` district in `data/tool-notes.json` reads that file (`externalFile`) and has `pageElsewhere: true`, so `build_tools.py` writes no district page for it. It also sets `offSheet: true`: it is not one of this sheet's grid squares but a neighbouring sheet with its own domain and index, so it is left out of the home page cards and of the `Ruter` nav on `/tools.html`, appearing instead under `Veiviser · Signposts` on the home page (the `gen:sheets` region) and in its own `Nabokartblad · Neighbouring sheet` nav on `/tools.html`. All 94 pages stay in `data/tools.json`, in the search and in every facet, and `/tools.html` still lists them — that page is the whole catalogue. A facet's count line names squares and sheets apart. Entries whose page is elsewhere on austegard.com are skipped there, because they are listed in their own district. To add an experiment page, add it to the experiments repo's `pages.json`, never here. `/lab/index.html` is a redirect stub to `/experiments/` (the hand-picked Lab district was merged into Experiments on 2026-12-15). Never create an `/experiments/` directory in this repo: that path belongs to the project site.
- `/etc/`: The "Essays & Charts" district: three longer pieces to read (AI deployment, US housing costs, an annotated 1971 CIA guide). Renamed from "Etc" on 2026-12-29; `Etc` named the bin rather than the contents.
- **Renaming a district**: its card, nav entry and blurb come from `data/tool-notes.json`, but a district page's own `<title>`, `<meta name="description">`, breadcrumb and `<h1>` are hand-written — only `gen:blurb`, `gen:tools` and `gen:readmes` are generated. Change both, or the page keeps greeting people by the old name.
- `/found/`: The found-item QR generator and the recovery page its labels point at. Listed under the "Web & File Utilities" district (which carries `found` in its `dirs`), so the pair stays together on disk.
- `/facets/`: The facet index, **generated whole** by `scripts/build_tools.py` — `facets/index.html` and one `facets/<key>/index.html` per facet. Never hand-edit a file in it; change the facet declarations in `scripts/site-search/labels.yml`, or a page's tags, and run the build. A district is where a page lives, one directory per page; a facet is what a page is about, and a page has any number of them. Each page declares its own `<meta name="tags" content="lowercase, comma, separated">` in its `<head>` (experiment pages carry theirs in the experiments repo's `pages.json`, which `sync_experiments.py` brings across). The facets themselves are declared in `scripts/site-search/labels.yml`, the search's own curated vocabulary: a label with a `facet:` key (plus `facet_title` and `facet_blurb` where it names the key first) surfaces as a facet, and so does every label under it. `build_tools.py` matches a page's tags against those labels' names and aliases — the declarative half of what `catalog.py` does, no model at build time — and rolls them up. A tag that matches no label is still a search tag, which is not an error; `python3 scripts/build_tools.py --tags` lists the ones that might deserve an alias. Each facet page links to the search, which is the same vocabulary read loosely: the facet lists only pages whose own tags matched a label, the search reads the whole text. The link is a **query** (`/search/?q=<facet title>&kind=tool`), not `/search/?label=`. That filter takes one label and covers its subtree, but a facet is carried by up to nine labels, so a single label is the wrong handle: for `documents` the label that names it reaches 9 of its 23 pages, and the only label whose subtree covers `maps` is `biking`. Making the link exact would mean teaching `search/app.js` a multi-label filter — `S.label` is single-valued in five places. Facets are additive: with no label carrying a `facet:` the build writes the district files byte for byte as before.
- `/blog/`: Posts, `_template.html` and `_config.json`. `blog/index.html` and `feed.xml` are generated by `scripts/build_blog.py`; never edit them by hand.
- `/workers/`: Cloudflare Workers that pages here depend on, one folder each with its `wrangler.toml`. `rally-lobby` is the matchmaking room for Tilt Rally's multiplayer (one Durable Object per room code, WebSocket relay of the WebRTC handshake, origin-locked to austegard.com), and FileDrop (`/fd`) pairs its two pages through it too; deploy from its folder with `npx wrangler@4.20.0 deploy`. The site deploy copies these folders like any other, so never put secrets in them.
- `/motion-player/`: An installable PWA that plays YouTube videos inline with motion-based (device-orientation) pan/zoom/roll-stabilization plus touch gestures. Self-contained directory (own `manifest.webmanifest`, `sw.js`, icons) so the service-worker scope stays isolated; see `motion-player/README.md` and `motion-player/SPEC.md`.
- `/web-utilities/`: General-purpose web tools like formatters, converters, and bookmarklets, and the home of the "Utilities" district, which also draws from `/found/` and `/ai-tools/`. Renamed from "Web & File Utilities" on 2026-12-29, when the AI tools joined and the old name stopped covering them: what the 38 pages share is that you bring each one something you already have — a PDF, a CSV, a photo, a link, a session log.
- **Creating New Sections**: A section is a "district" in the code, the JSON and the CSS classes, and is shown on the site as **Rute · Grid square** — the map sheet's own unit, where "district" was region-scale on a one-island sheet. The key, `class="district"` and `data/tools.json`'s `districts` array keep the old name, because the search page and `scripts/site-search/` read them. Create a new directory (e.g., `/new-tools/`) and add an `index.html` modeled after `/biking/index.html`: a `data-sheet="band"` page whose `gen:blurb`, `gen:tools` and `gen:readmes` regions `scripts/build_tools.py` fills from the pages on disk (the `github-toc.js` element on those pages only lists bookmarklets from another repo). Add the district under `districts` in `data/tool-notes.json` (pages hosted outside this repo go in that district's `external` list, or in a JSON file named by `externalFile`, as the Experiments district does; `dirs` is a list, so an existing directory can join a district without moving a file, and `offSheet: true` marks a district that is a neighbouring site rather than a square here), then add its paths to the trigger list and its `index.html` to the `git add` line in `.github/workflows/build-blog.yml`. A new *facet* needs none of that: put `facet:`, `facet_title:` and `facet_blurb:` on the label in `scripts/site-search/labels.yml` that already collects the pages, and the build writes its page; a facet that no page reaches is a warning, so check `--tags` first. Choose the page's map with `<body data-sheet="full|band|off">`: `full` is the home page only (needs `home.css` and `sheet.js`), `band` puts a strip of the real map behind the top of the page (hubs, sections, the blog), `off` has no map. Copy markup from `/style-guide.html`. After creating a new section also make sure to update this file (AGENTS.md) accordingly!
- `/data/`: `tool-notes.json` is edited by hand (curated titles, blurbs, and the `added` date that orders every list newest first: run `python3 scripts/build_tools.py --stamp-dates` in a full clone after adding a tool to fill it from git); `tools.json` is generated from it and the pages on disk, and feeds the search on `/tools.html`.
- `/fonts/`: Self-hosted woff2 subsets of Fraunces, DM Sans and JetBrains Mono. Declared in `styles/style.css`; no other fonts and no Google Fonts.
- `/images/`: Site-wide images and assets. `images/map/` holds the three generated map SVGs (see Do / Don't; the inset's coast, quays and slipways are traced from FKB so the moles at Austegardsfjæra show, the sheet and band use N50; `build_flatoy.py --only seabed` writes `austegardsfjaera-seabed.png`, the shore and seabed heights for the tide); `images/plates/` holds engravings used as CSS masks; `images/og-austegard.png` is the link-preview image.
- `/scripts/`: Shared JavaScript files or scripts used by multiple pages. `build_site.py` runs the two generators, `build_tools.py` and `build_blog.py` (flags `--check`, `--dry-run`); `map/build_flatoy.py` regenerates the map; `sheet.js` is the map layer of the home page. `weather.js` puts the weather now at Austegarden (MET Norway locationforecast, cached in localStorage until the response's Expires) on every `full` and `band` page, in the home page's loupe (`.loupe .lens`, the inset map 600 m across; its clouds share sheet metres with the map behind), and in the Værvarsel card (`#wx-card`): a close lens on the cove at Austegardsfjæra, 90 m across (`data-detail`), drawn with its own shader path that floods the seabed (`images/map/austegardsfjaera-seabed.png`, `data-bed`) to the tide level from Kartverket's Se havnivå (`vannstand.kartverket.no`, metres above chart datum), with waves, foam, rain, sun glitter and snow exaggerated on purpose; a tide panel (24-hour curve, scrubber, play) and the forecast every three hours for twelve hours, with sky icons. Everywhere else: a one-line readout (`#wx` in the home cartouche, after the coordinates in the sheet bar elsewhere), fog fading the map, and, with WebGPU, wave lines, crest dashes, rain rings, snow and hatched cloud shadows drawn under the map lines. Every `.lens[data-view]` gets a canvas, and all canvases share one GPU device, the pipelines and one distance field per map. Every `band` page loads it (`blog/_template.html` and `scripts/build_blog.py` carry the tag); add it to a new one. `?wx=ws:12,wd:200,cl:90,pr:2,fog:0,t:8,sym:rain` previews any weather. Headless Chromium destroys a WebGPU device that draws to a canvas, so check it headful under `xvfb-run`.
- `/styles/`: CSS stylesheets. `style.css` is shared and site-wide (tokens, type, components), `home.css` is the home page only, `blog.css` is article reading styles. `/style-guide.html` documents them.

## Development Workflow

1. **Understand first**: Explore the relevant code structure before making changes (tree-sitter queries beat whole-file reads)
2. **Make changes**: Implement requested features or fixes
3. **Test**: Run tests if applicable (`npm test`)
4. **Commit**: Use clear, descriptive commit messages

## Do / Don't

- **Do**: Follow the `tool-name.html` + `tool-name_README.md` pattern when creating new tools.
- **Do**: Use hyphen-separated names for new files to maintain consistency.
- **Don't**: Generate or commit `_MAP.md` code maps — they are retired in favor of dynamic tree-sitter parsing.
- **Don't**: Edit any files in the `_site/` directory directly; it is a build output.
- **Don't**: Commit `sitemap.xml` to the repository. The deploy generates it.
- **Do**: Give a new page a `<meta name="tags" content="...">` line in its `<head>`, next to its description: a handful of lowercase, comma-separated tags for what it is and what it uses. They feed both the facets and the site search, and the build warns about a page that has none.
- **Don't**: Edit a generated region by hand. Text between `<!--gen:NAME-->` and `<!--/gen:NAME-->`, `feed.xml`, `blog/index.html`, `tools.html`, `data/tools.json` and everything under `facets/` are written by `python3 scripts/build_site.py`; change the source pages or `data/tool-notes.json` and run it (CI also runs it on `main` and commits the result).
- **Do**: Keep the order control. District lists and `/tools.html` carry Newest / A–Z buttons (`.sort-ctl`, written by `build_tools.py` into the `gen:tools` and `gen:hub` regions, run by `scripts/sort-list.js`). Newest is the default and the generated order, so it also stands without JS; the home cards show the five newest tools of each district (`cardPlaces` overrides), and each card title links to its district page.
- **Do**: Run `python3 scripts/build_site.py --check` after adding, renaming or removing a tool page or a post; it exits 1 and lists what is stale.
- **Do**: Keep `Kartdata © Kartverket (CC BY 4.0)` in the footer of every page with `data-sheet="band"` or `"full"`, and in any caption that shows map data. The map SVGs are Kartverket open data under CC BY 4.0, so this is a licence requirement. Regenerate them with `python3 scripts/map/build_flatoy.py`, never by hand.
- **Don't**: Rewrite tool pages to use the shared CSS. They stay self-contained with their own styles. Any change to `styles/style.css` must keep the pages that do link it looking right, and the legacy custom-property names (`--grouch`, `--bg`, `--link` and so on) must keep working.
- **Don't**: Add fonts, a font service or a third-party request to pages that use the shared CSS. Fonts are local, in `/fonts`. The exceptions are `weather.js`'s requests to `api.met.no` (the forecast, credited as MET Norway) and, on the home page, `vannstand.kartverket.no` (the tide, credited as Kartverket's Se havnivå); both are CORS-open.

## PR Instructions

- The repository does not have a `CONTRIBUTING.md` file with explicit instructions.
- The CI/CD workflow is configured to run on every push to the `main` branch. For significant changes, it is advisable to work on a separate branch and create a Pull Request.
- **Preview builds**: When you push to a non-main branch, a preview site is automatically deployed to Cloudflare Pages (see [Branch Preview Builds](#branch-preview-builds)). The workflow does not post a comment on the PR — the preview URL lives in the workflow run's job summary.
- **Include preview link in PR description**: When creating a PR, include a link to the [Branch Preview workflow runs](https://github.com/oaustegard/oaustegard.github.io/actions/workflows/branch-preview.yml) so the reviewer can find the `*.pages.dev` preview URL from the workflow summary.

## Additional Context

- **Deployment**: pushes to `main` that touch posts, tool pages, the notes file or a generator run the Build site workflow (`.github/workflows/build-blog.yml`), which commits regenerated listings. `.github/workflows/deploy.yml` then publishes to GitHub Pages.
- **Generated Sitemap**: `deploy.yml` writes `sitemap.xml` from the HTML files it finds. It is not stored in the repository but is on the live site at `https://austegard.com/sitemap.xml`. The 404 page uses it to find pages that moved.
- **No JS/CSS Bundling**: The project does not use a modern asset pipeline (like Webpack or Vite). Scripts and styles are included directly in the HTML files.
