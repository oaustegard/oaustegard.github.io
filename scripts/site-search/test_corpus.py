#!/usr/bin/env python3
"""Offline tests for corpus.py: no network, no Shimmer download (a word-level stand-in counts tokens).

    python3 scripts/site-search/test_corpus.py
"""
from __future__ import annotations

import argparse
import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import corpus  # noqa: E402


class FakeTok(corpus.Tok):
    """One token per word or punctuation mark, like WordPiece on common words."""

    def __init__(self) -> None:  # no tokenizer object
        pass

    def counts(self, texts: list[str]) -> list[int]:
        return [len(re.findall(r"\w+|[^\w\s]", t)) for t in texts]

    def count(self, text: str) -> int:
        return self.counts([text])[0]


def words(n: int, tag: str = "w") -> str:
    return " ".join(f"{tag}{i}" for i in range(n))


class FetchTests(unittest.TestCase):
    """A local server: first two hits on /flaky answer 503 then 429, /missing is 404; tracks concurrency."""

    def test_retries_user_agent_and_concurrency_cap(self) -> None:
        import http.server
        import threading
        import time

        state = {"flaky": 0, "inflight": 0, "peak": 0, "ua": set()}
        lock = threading.Lock()

        class H(http.server.BaseHTTPRequestHandler):
            def log_message(self, *a):  # silence
                pass

            def do_GET(self):
                with lock:
                    state["inflight"] += 1
                    state["peak"] = max(state["peak"], state["inflight"])
                    state["ua"].add(self.headers.get("User-Agent"))
                try:
                    time.sleep(0.05)
                    if self.path == "/flaky":
                        with lock:
                            state["flaky"] += 1
                            n = state["flaky"]
                        if n <= 2:
                            self.send_response(503 if n == 1 else 429)
                            self.send_header("Retry-After", "0")
                            self.end_headers()
                            return
                    code = 404 if self.path == "/missing" else 200
                    body = b"ok"
                    self.send_response(code)
                    self.send_header("Content-Type", "text/html")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                finally:
                    with lock:
                        state["inflight"] -= 1

        srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{srv.server_address[1]}"
        old = corpus.BACKOFF_START
        corpus.BACKOFF_START = 0.01
        try:
            f = corpus.Fetcher()
            r = f.get(base + "/flaky")
            self.assertEqual((r.status, state["flaky"]), (200, 3))        # two retries, then success
            self.assertEqual(f.get(base + "/missing").status, 404)       # final answers are not retried
            f.map([f"{base}/p{i}" for i in range(24)], f.get)
            self.assertLessEqual(state["peak"], corpus.MAX_CONCURRENCY)
            self.assertEqual(state["ua"], {corpus.USER_AGENT})
            srv.shutdown()
            srv.server_close()
            dead = corpus.Fetcher()
            old_r = corpus.FETCH_RETRIES
            corpus.FETCH_RETRIES = 1
            try:
                self.assertIsNone(dead.get(base + "/x"))                  # failure is None, not an empty page
            finally:
                corpus.FETCH_RETRIES = old_r
            self.assertEqual(dead.failures, [base + "/x"])
        finally:
            corpus.BACKOFF_START = old


class MarkdownTests(unittest.TestCase):
    def test_syntax_stripped_identifiers_kept(self) -> None:
        blocks, fm = corpus.md_blocks(
            "---\ntitle: T\ndescription: >\n  two\n  lines\n---\n# H\n\nUse `snake_case` and __init__, **bold**, "
            "_it_, [a link](https://x.io/p?q=1) and https://github.com/o/r/blob/main/F.md?plain=1.\n\n"
            "```py\nx = foo_bar(1)\n```\n")
        self.assertEqual(fm, {"title": "T", "description": "two lines"})
        self.assertEqual(blocks[0], ("h", 1, "H"))
        self.assertEqual(blocks[1][2], "Use snake_case and __init__, bold, it, a link and github.com/o/r/blob/main/F.md.")
        self.assertEqual(blocks[2], ("p", 0, "x = foo_bar(1)"))

    def test_table_list_setext_and_html(self) -> None:
        blocks, _ = corpus.md_blocks(
            "<h1 align=\"center\">Top &amp; Co</h1>\n\nSub\n---\n\n| a | b |\n|---|:-:|\n| `x|y` | 2 |\n\n"
            "- one\n  more\n- [ ] two\n\n<details><summary>S</summary>\n\nbody\n\n</details>\n\n[1]: http://r\n")
        texts = [b[2] for b in blocks]
        self.assertEqual(blocks[0], ("h", 1, "Top & Co"))
        self.assertEqual(blocks[1], ("h", 2, "Sub"))
        self.assertIn("a | b", texts)
        self.assertIn("x|y | 2", texts)
        self.assertIn("one more", texts)
        self.assertIn("two", texts)
        self.assertNotIn("http://r", " ".join(texts))


class HtmlTests(unittest.TestCase):
    def test_chrome_dropped_and_words_not_glued(self) -> None:
        page = corpus.parse_html_page(
            "<html><head><title>My Tool | Oskar Austegard</title><meta name='description' content='D'></head><body>"
            "<header class='sheet-bar'>coords 60N</header><main id='main'><h1>My Tool</h1>"
            "<ul><li><a><span>Tire Calculator</span><span>How much air</span></a></li></ul>"
            "<table><tr><th>k</th><th>v</th></tr><tr><td>a</td><td>b</td></tr></table>"
            "<script>var x=1</script><select><option>Norway</option></select></main><footer>foot</footer></body></html>",
            "https://austegard.com/x.html", ["main#main", "body"])
        texts = [b[2] for b in page.blocks]
        self.assertEqual(page.title, "My Tool")
        self.assertEqual(page.description, "D")
        self.assertIn("Tire Calculator How much air", texts)
        self.assertIn("k | v", texts)
        flat = " ".join(texts)
        for noise in ("coords", "foot", "var x", "Norway"):
            self.assertNotIn(noise, flat)

    def test_redirect_stub_and_dates(self) -> None:
        page = corpus.parse_html_page(
            "<html><head><meta http-equiv='refresh' content='0; url=https://muninn.austegard.com/blog/a.html'>"
            "</head><body><p>moved</p></body></html>", "https://austegard.com/blog/a.html", ["body"])
        self.assertEqual(page.redirect_to, "https://muninn.austegard.com/blog/a.html")
        page = corpus.parse_html_page(
            "<html><head><meta name='article:published_time' content='2026-11-05T15:52:02Z'></head>"
            "<body><article><p>text</p></article></body></html>", "https://m/x.html", ["article"])
        self.assertEqual(page.date, "2026-11-05")
        page = corpus.parse_html_page("<html><body><article><p>t</p></article></body></html>",
                                      "https://m/perch/fly-2026-11-27-x.html", ["article"])
        self.assertEqual(page.date, "2026-11-27")


class ChunkTests(unittest.TestCase):
    tok = FakeTok()

    def test_cap_packing_and_oversize(self) -> None:
        secs = [corpus.Section(["A"], [words(200, "a"), words(200, "b"), words(100, "c")]),
                corpus.Section(["B"], [words(900, "d") + ".", "tiny"])]
        chunks = corpus.chunk_sections(secs, self.tok, cap=350)
        self.assertTrue(all(n <= 350 for _, _, n in chunks))
        a = [c for c in chunks if c[0] == "A"]
        self.assertEqual(len(a), 2)                      # 200 | 200+100: never splits a paragraph that fits
        self.assertTrue(a[1][1].startswith("b0") and "c0" in a[1][1])
        d = [c for c in chunks if c[0] == "B"]
        self.assertEqual(sum(n for _, t, n in d if t != "tiny"), 900 + 1)  # nothing lost in the split

    def test_short_dropped_duplicates_dropped_and_title_path(self) -> None:
        doc = corpus.Doc("https://x/y", "Title", "repo", "r", "doc", None, None,
                         [("h", 1, "Title"), ("p", 0, words(15, "p")), ("h", 2, "Sub"), ("p", 0, "too short"),
                          ("h", 2, "Sub2"), ("p", 0, words(15, "q"))])
        chunks, n_short = corpus.doc_chunks(doc, self.tok)
        self.assertEqual([(h, n) for h, _, n in chunks], [("", 15), ("Sub2", 15)])
        self.assertEqual(n_short, 1)
        seen: set[str] = set()
        stats: dict = {}
        recs1, _ = corpus.build([doc], self.tok, seen, stats)
        recs2, ents2 = corpus.build([doc], self.tok, seen, stats)    # same texts again: all duplicates
        self.assertEqual(len(recs1), 2)
        self.assertEqual((recs2, ents2), ([], []))
        self.assertEqual(recs1[0]["doc_id"], corpus.doc_id_for("https://x/y"))
        self.assertEqual(recs1[1]["chunk_id"], recs1[0]["doc_id"] + ":001")


class UrlTests(unittest.TestCase):
    def test_site_urls(self) -> None:
        self.assertEqual(corpus.canon_site_url("https://austegard.com/games/doom/index.html"),
                         "https://austegard.com/games/doom/")
        self.assertEqual(corpus.canon_site_url("https://austegard.com/index.html"), "https://austegard.com/")
        self.assertEqual(corpus.readme_candidates("/biking/tire-volume.html"), ["/biking/tire-volume_README.md"])
        self.assertEqual(corpus.readme_candidates("/ai-tools/latent-calculator/index.html"),
                         ["/ai-tools/latent-calculator_README.md"])


class ExperimentPagesTests(unittest.TestCase):
    """experiments.austegard.com is crawled from its own sitemap.xml, joined to its pages.json."""

    def fetcher(self, files: dict[str, tuple[str, bytes]]):
        class F:
            def get(self, url, headers=None, use_cache=True):
                if url not in files:
                    return corpus.Response(url, 404, "text/html", b"", url)
                ct, body = files[url]
                return corpus.Response(url, 200, ct, body, url)
        return F()

    def test_join_and_missing(self) -> None:
        import json as _json
        ex = corpus.EXPERIMENTS
        sitemap = (f'<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
                   f"<url><loc>{ex}</loc></url><url><loc>{ex}a/web/</loc></url><url><loc>{ex}b/x.html</loc></url>"
                   f"</urlset>").encode()
        pages = {"pages": [{"url": ex + "a/web/", "title": "A page", "blurb": "Does a", "experiment": "a",
                            "external": False, "primary": True},
                           {"url": "https://austegard.com/bsky/x/", "title": "X", "blurb": "", "experiment": "x",
                            "external": True, "primary": True}]}
        f = self.fetcher({ex + "sitemap.xml": ("application/xml", sitemap),
                          ex + "pages.json": ("application/json", _json.dumps(pages).encode())})
        stats: dict = {}
        got = corpus.experiment_pages(f, stats)
        self.assertEqual(set(got), {ex, ex + "a/web/", ex + "b/x.html"})
        self.assertEqual(got[ex + "a/web/"]["title"], "A page")
        self.assertEqual(got[ex + "b/x.html"], {})                     # in the sitemap, not in pages.json
        self.assertNotIn("https://austegard.com/bsky/x/", got)          # external pages are crawled elsewhere
        self.assertIn("unavailable", str(stats["experiments"]))       # experiment27 not served by this fake
        self.assertTrue(str(stats["experiments"]).startswith("3;"))
        stats2: dict = {}
        self.assertEqual(corpus.experiment_pages(self.fetcher({}), stats2), {})   # not deployed yet: skip, no failure
        self.assertIn("unavailable", stats2["experiments"])


class RepoTests(unittest.TestCase):
    def make_repo(self, root: Path, name: str, files: dict[str, str]) -> Path:
        d = root / name
        (d / ".git").mkdir(parents=True)
        for rel, text in files.items():
            p = d / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(text)
        return d

    def test_md_files_filters(self) -> None:
        with tempfile.TemporaryDirectory() as t:
            d = self.make_repo(Path(t), "r", {
                "README.md": "# R", "docs/a.md": "# A", "data/x.md": "# X", ".github/y.md": "# Y",
                "a/node_modules/z.md": "# Z", "big.md": "x" * (corpus.MD_MAX_BYTES + 1), "LICENSE.md": "mit",
                "notes.txt": "no"})
            files, skipped = corpus.md_files(d)
            self.assertEqual(files, ["README.md", "docs/a.md"])
            self.assertEqual((skipped["too_big"], skipped["skip_dir"], skipped["skip_name"]), (1, 3, 1))
            old = corpus.MD_MAX_FILES_PER_REPO
            corpus.MD_MAX_FILES_PER_REPO = 1
            try:
                files, skipped = corpus.md_files(d)
            finally:
                corpus.MD_MAX_FILES_PER_REPO = old
            self.assertEqual((files, skipped["over_cap"]), (["README.md"], 1))

    def test_github_api_path_filters_and_clones(self) -> None:
        listing = [
            {"name": "keep", "fork": False, "private": False, "description": "d", "topics": ["t"], "language": "Python",
             "archived": False, "default_branch": "trunk", "pushed_at": "2026-01-02T00:00:00Z"},
            {"name": "forked", "fork": True, "private": False},
            {"name": "secret", "fork": False, "private": True},
            {"name": "oaustegard.github.io", "fork": False, "private": False},
            {"name": "muninn.austegard.com", "fork": False, "private": False},
        ]
        with tempfile.TemporaryDirectory() as t:
            cloned: list[str] = []

            def fake_clone(name: str, root: Path):
                cloned.append(name)
                if name == "oaustegard.github.io":  # the site repo: folder READMEs kept, tool-page READMEs left out
                    return self.make_repo(root, name, {"bsky/list-check/README.md": "# List check\n\n" + words(20, "l"),
                                                       "bsky/tool_README.md": "# Tool\n\n" + words(20, "t")})
                return self.make_repo(root, name, {"README.md": "# Keep\n\n" + words(20), "SKILL.md": "# S\n\n" + words(20, "s")})

            old = (corpus.github_list_repos, corpus.clone_sparse_md)
            corpus.github_list_repos = lambda fetcher: listing
            corpus.clone_sparse_md = fake_clone
            try:
                args = argparse.Namespace(github_api=True, repos_dir=None, repo_meta=None, clone_dir=t, limit=None)
                docs, stats = corpus.crawl_repos(args, corpus.Fetcher())
            finally:
                corpus.github_list_repos, corpus.clone_sparse_md = old
        self.assertEqual(sorted(cloned), ["keep", "oaustegard.github.io"])
        self.assertEqual(sorted(d.url for d in docs), [
            "https://github.com/oaustegard/keep/blob/trunk/README.md",
            "https://github.com/oaustegard/keep/blob/trunk/SKILL.md",
            "https://github.com/oaustegard/oaustegard.github.io/blob/HEAD/bsky/list-check/README.md"])
        self.assertEqual({d.kind for d in docs}, {"readme", "skill"})
        keep = next(d for d in docs if d.section == "keep")
        self.assertEqual(keep.extra["repo"]["topics"], ["t"])
        self.assertEqual(stats["skipped_files"]["oaustegard.github.io"]["skip_name"], 1)
        self.assertEqual(sorted(n for n, _ in stats["skipped"]), ["forked", "muninn.austegard.com", "secret"])

    def test_github_listing_paginates(self) -> None:
        pages = {1: [{"name": f"r{i}"} for i in range(100)], 2: [{"name": "last"}]}
        calls: list[str] = []

        class F:
            def get(self, url, headers=None, use_cache=True):
                calls.append(url)
                page = int(re.search(r"&page=(\d+)", url).group(1))
                return corpus.Response(url, 200, "application/json", __import__("json").dumps(pages[page]).encode(), url)

        out = corpus.github_list_repos(F())
        self.assertEqual(len(out), 101)
        self.assertTrue(all("type=owner&per_page=100" in c for c in calls))


if __name__ == "__main__":
    unittest.main()
