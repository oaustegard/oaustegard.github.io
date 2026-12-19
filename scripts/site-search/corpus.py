#!/usr/bin/env python3
"""Corpus builder for the unified austegard.com search.

Reads three sources and writes one gzip JSONL of chunks plus a docs.json:

  austegard   austegard.com, crawled live from /sitemap.xml, joined to /data/tools.json,
              with the paired <name>_README.md appended to each tool page; plus the pages of
              experiments.austegard.com (the experiments repo's own site, on Cloudflare Pages), from its
              /sitemap.xml joined to its /pages.json, as kind "experiment".
  muninn      muninn.austegard.com, crawled live from the /blog/, /perch/, /scratch/ and
              /references/ index pages plus /resume.html.
  repos       markdown files of the public, non-fork oaustegard repos. In CI the list comes
              from the GitHub API (--github-api) and each repo is cloned sparse; locally
              (--repos-dir) already-cloned repos are read from a directory.

Chunking: split on headings (h1..h3 / # .. ###), then pack paragraphs into chunks of at
most 350 WordPiece tokens counted with Shimmer's tokenizer. A paragraph is split only
when it alone exceeds the cap. Chunks under 12 tokens and exact duplicate chunk texts
(across the whole corpus, first kept) are dropped.

Standard library plus beautifulsoup4 and tokenizers (model2vec[sparse] supplies Shimmer's
tokenizer; `tokenizers` alone is the fallback). See README.md in this directory.
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import dataclasses
import datetime as dt
import gzip
import hashlib
import html as htmllib
import json
import math
import os
import random
import re
import shutil
import statistics
import subprocess
import sys
import tempfile
import textwrap
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Callable, Iterable, Optional

from bs4 import BeautifulSoup, Comment, NavigableString, Tag

# --------------------------------------------------------------------------- constants

USER_AGENT = "site-search-corpus/1.0 (static-site index build; +https://austegard.com)"
MAX_CONCURRENCY = 4
FETCH_RETRIES = 4
FETCH_TIMEOUT = 30
BACKOFF_START = 1.0  # seconds before the first retry; doubles each time, capped at 30

SITE = "https://austegard.com"
MUNINN = "https://muninn.austegard.com"
GITHUB_USER = "oaustegard"
# muninn.austegard.com is crawled as a site and its repo is left out. The austegard.com repo is crawled as a repo
# too, so its folder READMEs (bsky/list-check/README.md), which no page serves, are found under GitHub; its
# `<page>_README.md` files are left out there because the site stage already appends each to its tool page.
SKIP_REPOS = {"muninn.austegard.com"}
SITE_REPO_SKIP = {"oaustegard.github.io": re.compile(r"_README\.md$", re.I)}

CAP_TOKENS = 350
MIN_TOKENS = 12
TOKENIZER_REPO = "minishlab/shimmer"

MD_MAX_BYTES = 200 * 1024
MD_MAX_FILES_PER_REPO = 1500
MD_SKIP_DIRS = {"data", "results", "cache", "vendor", "node_modules", "third_party", "fixtures", ".github", ".git",
                # experiment working material: per-run outputs, drafts, prompts and arms rather than write-ups
                "n20", "outputs", "drafts", "finals", "final", "tasks", "context", "runs", "prompts", "reviews",
                "blind", "arms", "transcripts", "logs", "samples"}
# Files deeper than this many path segments are kept only when they are a write-up by name.
MD_MAX_DEPTH = 3
MD_DEEP_KEEP = {"readme.md", "results.md", "report.md"}
MD_SKIP_FILES = {"license.md", "licence.md", "code_of_conduct.md"}

HEADING_SEP = " › "

MUNINN_INDEXES = ["/blog/", "/perch/", "/scratch/", "/references/"]
MUNINN_EXTRA = ["/resume.html"]

# Elements never carrying visible prose, plus form controls (their option lists are noise).
DROP_TAGS = [
    "script", "style", "noscript", "template", "svg", "canvas", "iframe", "object", "embed",
    "nav", "footer", "select", "datalist", "option", "optgroup", "textarea", "button", "input",
    "audio", "video", "picture", "map", "link", "meta", "head", "dialog",
]
# Site chrome by selector: the map sheet, weather readouts, skip links, crumbs, footers.
DROP_SELECTORS = [
    ".sheet-bar", ".skip", ".plane-wrap", ".plane", ".km", ".loupe", ".lens", ".leader",
    ".wx-card", "#wx-card", "#wx", ".wx", ".coords", ".crumbs", ".site-foot", ".legend-strip",
    ".oscar", ".colo", ".back-link", "muninn-search", ".bsky-section", "#bsky-engagement",
    "[hidden]", "[aria-hidden=true]", '[style*="display:none"]', '[style*="display: none"]',
]
# Regions of austegard.com district pages that are generated from other pages (tool
# blurbs and README bodies); the source pages are indexed on their own.
DROP_SELECTORS_AUSTEGARD = ["[data-gen]", ".gen-readmes", "#readmes"]

BLOCK_TAGS = {
    "address", "article", "aside", "blockquote", "body", "caption", "center", "details", "dd", "div",
    "dl", "dt", "fieldset", "figcaption", "figure", "form", "header", "hr", "li", "main", "ol", "p",
    "section", "summary", "ul", "legend", "tr", "table", "thead", "tbody", "tfoot", "menu", "label",
}

ZERO_WIDTH = re.compile("[​‌‍⁠﻿­]")
WS = re.compile(r"\s+")
ISO_DATE = re.compile(r"(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)")
MONTHS = {m: i for i, m in enumerate(
    ["january", "february", "march", "april", "may", "june", "july", "august", "september",
     "october", "november", "december"], 1)}
LONG_DATE = re.compile(
    r"\b(January|February|March|April|May|June|July|August|September|October|November|December)"
    r"\s+(\d{1,2}),?\s+(\d{4})\b", re.I)

LOCK = threading.Lock()


def log(*a: Any) -> None:
    with LOCK:
        print(*a, file=sys.stderr, flush=True)


# --------------------------------------------------------------------------- small helpers

def norm_ws(s: str) -> str:
    return WS.sub(" ", ZERO_WIDTH.sub("", s)).strip()


def doc_id_for(url: str) -> str:
    return hashlib.sha1(url.encode("utf-8")).hexdigest()[:12]


def alnum_key(s: str) -> str:
    return re.sub(r"[^0-9a-z]+", "", s.lower())


def to_iso_date(s: Optional[str]) -> Optional[str]:
    """Return YYYY-MM-DD for the first date found in s, else None."""
    if not s:
        return None
    m = ISO_DATE.search(s)
    if m:
        y, mo, d = (int(x) for x in m.groups())
        try:
            return dt.date(y, mo, d).isoformat()
        except ValueError:
            pass
    m = LONG_DATE.search(s)
    if m:
        try:
            return dt.date(int(m.group(3)), MONTHS[m.group(1).lower()], int(m.group(2))).isoformat()
        except ValueError:
            return None
    return None


def humanize_slug(slug: str) -> str:
    s = re.sub(r"\.(html?|md)$", "", slug, flags=re.I)
    s = re.sub(r"[-_]+", " ", s).strip()
    return s[:1].upper() + s[1:] if s else s


def shorten_url(u: str) -> str:
    """Bare URL in prose -> host/path without scheme, query or fragment, at most ~60 chars."""
    try:
        p = urllib.parse.urlsplit(u)
    except ValueError:
        return u
    host = p.netloc.lower()
    host = host[4:] if host.startswith("www.") else host
    path = p.path.rstrip("/")
    out = host + path
    if len(out) > 60:
        segs = out.split("/")
        out = segs[0]
        for s in segs[1:]:
            if len(out) + 1 + len(s) > 60:
                break
            out += "/" + s
    return out


# --------------------------------------------------------------------------- tokenizer

class Tok:
    """Shimmer's WordPiece tokenizer with truncation disabled (it ships with max_length 2048)."""

    def __init__(self, tokenizer: Any):
        self.t = tokenizer
        self.t.no_truncation()
        self.t.no_padding()

    def counts(self, texts: list[str]) -> list[int]:
        if not texts:
            return []
        return [len(e.ids) for e in self.t.encode_batch(texts, add_special_tokens=False)]

    def count(self, text: str) -> int:
        return len(self.t.encode(text, add_special_tokens=False).ids)


def load_tokenizer(path: Optional[str] = None) -> Tok:
    if path:
        from tokenizers import Tokenizer
        return Tok(Tokenizer.from_file(path))
    try:
        from model2vec.sparse import SparseStaticModel
        model = SparseStaticModel.from_pretrained(TOKENIZER_REPO, force_download=False)
        return Tok(model.tokenizer)
    except Exception as e:  # noqa: BLE001 - any failure here has the same fallback
        log(f"[tokenizer] SparseStaticModel unavailable ({type(e).__name__}: {e}); using tokenizers.from_pretrained")
        from tokenizers import Tokenizer
        return Tok(Tokenizer.from_pretrained(TOKENIZER_REPO))


# --------------------------------------------------------------------------- HTTP

@dataclasses.dataclass
class Response:
    url: str
    status: int
    content_type: str
    body: bytes
    final_url: str

    @property
    def is_html(self) -> bool:
        return "html" in self.content_type.lower()

    def text(self) -> str:
        m = re.search(r"charset=([\w-]+)", self.content_type, re.I)
        enc = m.group(1) if m else "utf-8"
        try:
            return self.body.decode(enc, errors="replace")
        except LookupError:
            return self.body.decode("utf-8", errors="replace")


class Fetcher:
    """GET with at most MAX_CONCURRENCY requests in flight, retries with backoff, optional disk cache.

    get() returns a Response for any HTTP answer that is final (200, 404, other 4xx) and
    None when the request could not be completed after the retries; the caller counts those.
    """

    def __init__(self, cache_dir: Optional[Path] = None):
        self.sem = threading.BoundedSemaphore(MAX_CONCURRENCY)
        self.cache_dir = cache_dir
        self.failures: list[str] = []
        if cache_dir:
            cache_dir.mkdir(parents=True, exist_ok=True)
        self._robots: dict[str, Optional[urllib.robotparser.RobotFileParser]] = {}

    def _cache_paths(self, url: str) -> tuple[Path, Path]:
        h = hashlib.sha1(url.encode()).hexdigest()
        assert self.cache_dir is not None
        d = self.cache_dir / h[:2]
        return d / (h + ".json"), d / (h + ".body")

    def get(self, url: str, headers: Optional[dict[str, str]] = None, use_cache: bool = True) -> Optional[Response]:
        if self.cache_dir and use_cache:
            meta_p, body_p = self._cache_paths(url)
            if meta_p.exists() and body_p.exists():
                m = json.loads(meta_p.read_text())
                return Response(url, m["status"], m["content_type"], body_p.read_bytes(), m["final_url"])
        hdrs = {"User-Agent": USER_AGENT, "Accept": "*/*", "Accept-Encoding": "identity"}
        hdrs.update(headers or {})
        delay = BACKOFF_START
        last = ""
        for attempt in range(FETCH_RETRIES + 1):
            with self.sem:
                try:
                    req = urllib.request.Request(url, headers=hdrs)
                    with urllib.request.urlopen(req, timeout=FETCH_TIMEOUT) as r:
                        resp = Response(url, r.status, r.headers.get("Content-Type", ""), r.read(), r.geturl())
                    return self._store(url, resp, use_cache)
                except urllib.error.HTTPError as e:
                    body = e.read() if hasattr(e, "read") else b""
                    if e.code in (408, 425, 429) or e.code >= 500:
                        last = f"HTTP {e.code}"
                        ra = e.headers.get("Retry-After") if e.headers else None
                        if ra and ra.isdigit():
                            delay = max(delay, min(float(ra), 60.0))
                    else:
                        resp = Response(url, e.code, e.headers.get("Content-Type", "") if e.headers else "", body, url)
                        return self._store(url, resp, use_cache)
                except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as e:
                    last = f"{type(e).__name__}: {e}"
            if attempt < FETCH_RETRIES:
                time.sleep(delay + random.random() * 0.5)
                delay = min(delay * 2, 30.0)
        log(f"[fetch] giving up on {url}: {last}")
        self.failures.append(url)
        return None

    def _store(self, url: str, resp: Response, use_cache: bool) -> Response:
        if self.cache_dir and use_cache:
            meta_p, body_p = self._cache_paths(url)
            meta_p.parent.mkdir(parents=True, exist_ok=True)
            body_p.write_bytes(resp.body)
            meta_p.write_text(json.dumps({"status": resp.status, "content_type": resp.content_type,
                                          "final_url": resp.final_url}))
        return resp

    def allowed(self, url: str) -> bool:
        """robots.txt check for our user agent; a missing or unreadable robots.txt allows all."""
        p = urllib.parse.urlsplit(url)
        origin = f"{p.scheme}://{p.netloc}"
        if origin not in self._robots:
            rp: Optional[urllib.robotparser.RobotFileParser] = None
            r = self.get(origin + "/robots.txt")
            if r is not None and r.status == 200 and not r.is_html:
                rp = urllib.robotparser.RobotFileParser()
                rp.parse(r.text().splitlines())
            self._robots[origin] = rp
        rp = self._robots[origin]
        return True if rp is None else rp.can_fetch(USER_AGENT, url)

    def map(self, items: list[Any], fn: Callable[[Any], Any]) -> list[Any]:
        """fn over items on at most MAX_CONCURRENCY threads, results in input order."""
        with cf.ThreadPoolExecutor(max_workers=MAX_CONCURRENCY) as ex:
            return list(ex.map(fn, items))


# --------------------------------------------------------------------------- blocks

# A block is (kind, level, text): ("h", 1..6, heading text) or ("p", 0, paragraph text).
Block = tuple[str, int, str]


def clean_heading(text: str) -> str:
    return re.sub(r"\s*[#¶§]+$", "", norm_ws(text)).strip()


# Inline elements whose boundary may sit inside a word (styling); the others get a space when
# their text would otherwise run into a neighbour's ("Calculator" + "How much" -> "CalculatorHow").
WORD_INTERNAL_TAGS = {"b", "i", "em", "strong", "u", "sup", "sub", "mark", "small", "code", "kbd", "abbr", "s",
                      "del", "ins", "wbr", "tt", "var", "samp", "cite", "q"}
SENTINEL = "\x01"


def spaced_text(el: Tag) -> str:
    """get_text('') but with a space where two non-styling inline elements' words would otherwise join."""
    parts: list[str] = []
    for node in el.descendants:
        if isinstance(node, Comment):
            continue
        if isinstance(node, NavigableString):
            parts.append(str(node))
        elif isinstance(node, Tag) and node.name not in WORD_INTERNAL_TAGS:
            parts.append(SENTINEL)
    return re.sub(rf"(?<=\w){SENTINEL}+(?=\w)", " ", "".join(parts)).replace(SENTINEL, "")


def html_blocks(root: Tag) -> list[Block]:
    """Walk a (chrome-stripped) HTML subtree in document order into heading and paragraph blocks."""
    out: list[Block] = []
    buf: list[str] = []

    def flush() -> None:
        joined = "".join(buf)
        joined = re.sub(rf"(?<=\w){SENTINEL}+(?=\w)", " ", joined).replace(SENTINEL, "")
        text = norm_ws(joined)
        buf.clear()
        if text and re.search(r"\w", text):
            out.append(("p", 0, text))

    def walk(node: Tag) -> None:
        for child in node.children:
            if isinstance(child, Comment):
                continue
            if isinstance(child, NavigableString):
                buf.append(str(child))
                continue
            if not isinstance(child, Tag):
                continue
            name = (child.name or "").lower()
            if re.fullmatch(r"h[1-6]", name):
                flush()
                text = clean_heading(spaced_text(child))
                if text and re.search(r"\w", text):
                    out.append(("h", int(name[1]), text))
            elif name == "pre":
                flush()
                text = textwrap.dedent(child.get_text("")).strip("\n")
                text = "\n".join(l.rstrip() for l in text.split("\n"))
                text = re.sub(r"\n{3,}", "\n\n", ZERO_WIDTH.sub("", text)).strip()
                if re.search(r"\w", text):
                    out.append(("p", 0, text))
            elif name == "br":
                buf.append(" ")
            elif name == "table":
                flush()
                for tr in child.find_all("tr"):
                    cells = [norm_ws(c.get_text("")) for c in tr.find_all(["th", "td"])]
                    row = " | ".join(c for c in cells if c)
                    if re.search(r"\w", row):
                        out.append(("p", 0, row))
            elif name in BLOCK_TAGS:
                flush()
                walk(child)
                flush()
            elif name in WORD_INTERNAL_TAGS:
                walk(child)
            else:
                buf.append(SENTINEL)
                walk(child)
                buf.append(SENTINEL)

    walk(root)
    flush()
    return out


def prepare_soup(html_text: str) -> BeautifulSoup:
    """Parse HTML; big inline scripts and styles are cut first (JSON-LD kept) so large pages parse fast."""
    html_text = re.sub(r"<script\b(?![^>]*ld\+json)[^>]*>.*?</script\s*>", "", html_text, flags=re.S | re.I)
    html_text = re.sub(r"<style\b[^>]*>.*?</style\s*>", "", html_text, flags=re.S | re.I)
    return BeautifulSoup(html_text, "html.parser")


def drop_chrome(root: Tag, extra: Iterable[str] = ()) -> None:
    for name in DROP_TAGS:
        for el in root.find_all(name):
            el.decompose()
    for sel in list(DROP_SELECTORS) + list(extra):
        try:
            for el in root.select(sel):
                el.decompose()
        except Exception:  # noqa: BLE001 - a selector the parser rejects is skipped, never fatal
            continue
    for c in root.find_all(string=lambda s: isinstance(s, Comment)):
        c.extract()


def meta_content(soup: BeautifulSoup, *names: str) -> Optional[str]:
    for n in names:
        el = soup.find("meta", attrs={"name": n}) or soup.find("meta", attrs={"property": n})
        if el and el.get("content"):
            v = norm_ws(str(el["content"]))
            if v:
                return v
    return None


def jsonld_values(soup: BeautifulSoup, key: str) -> list[str]:
    vals: list[str] = []
    for s in soup.find_all("script", attrs={"type": re.compile("ld\\+json", re.I)}):
        try:
            data = json.loads(s.string or s.get_text() or "")
        except ValueError:
            continue
        stack = [data]
        while stack:
            d = stack.pop()
            if isinstance(d, dict):
                if isinstance(d.get(key), str):
                    vals.append(d[key])
                stack.extend(d.values())
            elif isinstance(d, list):
                stack.extend(d)
    return vals


TITLE_SUFFIXES = [
    r"\s*[|—–-]\s*Oskar Austegard\s*$", r"\s*[|—–-]\s*austegard\.com\s*$",
    r"\s*[—–-]\s*Muninn's Perch(?:\s*[—–-]\s*Oskar Austegard)?\s*$",
    r"\s*[—–|-]\s*Muninn(?:'s Blog)?(?:\s*[—–-]\s*Oskar Austegard)?\s*$",
]


def clean_title(t: Optional[str]) -> str:
    t = norm_ws(t or "")
    for pat in TITLE_SUFFIXES:
        t = re.sub(pat, "", t, flags=re.I)
    return t.strip()


@dataclasses.dataclass
class Page:
    """What an HTML page yields before it becomes a doc."""
    title: str
    title_src: str
    description: Optional[str]
    date: Optional[str]
    blocks: list[Block]
    robots_noindex: bool = False
    redirect_to: Optional[str] = None


def redirect_target(soup: BeautifulSoup, url: str) -> Optional[str]:
    """Target of a meta-refresh stub (delay of at most 2 s), which a crawler must not index as content."""
    el = soup.find("meta", attrs={"http-equiv": re.compile("^refresh$", re.I)})
    if not el:
        return None
    m = re.match(r"\s*(\d+(?:\.\d+)?)\s*;\s*url\s*=\s*['\"]?([^'\"]+)", str(el.get("content", "")), re.I)
    if not m or float(m.group(1)) > 2:
        return None
    return urllib.parse.urljoin(url, m.group(2).strip())


def parse_html_page(html_text: str, url: str, content_roots: list[str], extra_drop: Iterable[str] = (),
                    date_selectors: Iterable[str] = ()) -> Page:
    soup = prepare_soup(html_text)
    # --- metadata (read before chrome is dropped)
    title_tag = clean_title(soup.title.get_text("") if soup.title else "")
    og = clean_title(meta_content(soup, "og:title"))
    h1_el = soup.find("h1")
    h1 = clean_title(h1_el.get_text("") if h1_el else "")
    description = meta_content(soup, "description", "og:description", "article:summary")
    robots = (meta_content(soup, "robots") or "").lower()
    redirect_to = redirect_target(soup, url)

    date = None
    for key in ("article:published_time", "article:published", "datePublished", "date", "dc.date", "og:published_time"):
        date = to_iso_date(meta_content(soup, key))
        if date:
            break
    if not date:
        for v in jsonld_values(soup, "datePublished"):
            date = to_iso_date(v)
            if date:
                break
    if not date:
        for t in soup.find_all("time"):
            date = to_iso_date(str(t.get("datetime") or "") or t.get_text(" "))
            if date:
                break
    if not date:
        for sel in date_selectors:
            el = soup.select_one(sel)
            if el:
                date = to_iso_date(el.get_text(" "))
                if date:
                    break
    if not date:
        date = to_iso_date(urllib.parse.urlsplit(url).path)

    # --- content root
    root: Optional[Tag] = None
    for sel in content_roots:
        cand = soup.select_one(sel)
        if cand is not None and cand.get_text("", strip=True):
            root = cand
            break
    if root is None:
        root = soup.body or soup
    drop_chrome(root, extra_drop)
    blocks = html_blocks(root)

    title, src = "", ""
    for cand, s in ((og, "og"), (title_tag, "title"), (h1, "h1")):
        if cand:
            title, src = cand, s
            break
    return Page(title, src, description, date, blocks, "noindex" in robots, redirect_to)


# --------------------------------------------------------------------------- markdown

FENCE_RE = re.compile(r"^\s*(`{3,}|~{3,})(.*)$")
ATX_RE = re.compile(r"^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$")
HTML_H_RE = re.compile(r"^\s*<h([1-6])\b[^>]*>(.*?)</h\1>\s*$", re.I)
HR_RE = re.compile(r"^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$")
LIST_RE = re.compile(r"^\s*(?:[-*+]|\d{1,9}[.)])[ \t]+(.*)$")
TABLE_SEP_RE = re.compile(r"^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$")
REFDEF_RE = re.compile(r"^\s{0,3}\[[^\]]+\]:\s+\S+")
COMMENT_RE = re.compile(r"<!--.*?-->", re.S)
HTML_BREAK_TAGS = r"td|th|tr|li|p|div|br|h[1-6]|details|summary|blockquote|table|thead|tbody|ul|ol|hr|dt|dd|dl|figure|figcaption|section|article|center"
HTML_INLINE_TAGS = (r"a|img|span|b|i|em|strong|code|kbd|sub|sup|u|s|small|big|picture|source|font|abbr|mark|del|ins|"
                    r"video|audio|svg|path|nobr|wbr|tt|var|samp|cite|q|time|label|input|button|pre")
TAG_BREAK_RE = re.compile(rf"</?(?:{HTML_BREAK_TAGS})\b[^>]*>", re.I)
TAG_INLINE_RE = re.compile(rf"</?(?:{HTML_INLINE_TAGS})\b[^>]*>", re.I)
IMG_RE = re.compile(r"!\[([^\]]*)\]\((?:[^()\s]|\([^)]*\)|\s)*\)")
IMG_REF_RE = re.compile(r"!\[([^\]]*)\]\[[^\]]*\]")
LINK_RE = re.compile(r"\[([^\]]*)\]\((?:[^()\s]|\([^)]*\)|\s)*\)")
LINK_REF_RE = re.compile(r"\[([^\]]+)\]\[[^\]]*\]")
FOOTNOTE_RE = re.compile(r"\[\^[^\]]+\]")
AUTOLINK_RE = re.compile(r"<((?:https?|ftp)://[^>\s]+)>")
BARE_URL_RE = re.compile(r"https?://[^\s)>\]]+")
CODE_SPAN_RE = re.compile(r"(`+)(.+?)\1", re.S)
ESCAPE_RE = re.compile(r"\\([\\`*_{}\[\]()#+\-.!|>~<])")


def _shorten_match(m: re.Match) -> str:
    """Shorten a bare URL but leave the sentence punctuation that follows it where it was."""
    u = m.group(0)
    trail = re.search(r"[.,;:!?'\"]+$", u)
    tail = trail.group(0) if trail else ""
    return shorten_url(u[: len(u) - len(tail)]) + tail


def md_inline(s: str) -> str:
    """Strip markdown and inline HTML from one paragraph; code spans and identifiers are kept verbatim."""
    spans: list[str] = []

    def stash(m: re.Match) -> str:
        spans.append(m.group(2).strip())
        return f"\x00{len(spans) - 1}\x00"

    s = CODE_SPAN_RE.sub(stash, s)
    # alt text survives only when it reads like a caption; badge alts ("Build Status") are noise
    s = IMG_RE.sub(lambda m: m.group(1) if len(m.group(1).split()) >= 4 else "", s)
    s = IMG_REF_RE.sub(lambda m: m.group(1) if len(m.group(1).split()) >= 4 else "", s)
    for _ in range(2):
        s = LINK_RE.sub(r"\1", s)
    s = LINK_REF_RE.sub(r"\1", s)
    s = FOOTNOTE_RE.sub("", s)
    s = AUTOLINK_RE.sub(r"\1", s)
    s = TAG_BREAK_RE.sub(" ", s)
    s = TAG_INLINE_RE.sub("", s)
    s = re.sub(r"\*\*\*(.+?)\*\*\*", r"\1", s)
    s = re.sub(r"\*\*(.+?)\*\*", r"\1", s)
    s = re.sub(r"(?<![\w*])\*(?=\S)(.+?)(?<=\S)\*(?![\w*])", r"\1", s)
    s = re.sub(r"(?<!\w)__(?=\S)([^_]*?\s[^_]*?)(?<=\S)__(?!\w)", r"\1", s)  # not __init__
    s = re.sub(r"(?<![\w_])_(?=[^\s_])(.+?)(?<=[^\s_])_(?![\w_])", r"\1", s)
    s = re.sub(r"~~(.+?)~~", r"\1", s)
    s = ESCAPE_RE.sub(r"\1", s)
    s = BARE_URL_RE.sub(_shorten_match, s)
    s = re.sub(r"\x00(\d+)\x00", lambda m: spans[int(m.group(1))], s)
    return norm_ws(htmllib.unescape(s))


def split_table_row(line: str) -> list[str]:
    line = CODE_SPAN_RE.sub(lambda m: m.group(0).replace("|", "\x01"), line.strip()).replace("\\|", "\x01")
    if line.startswith("|"):
        line = line[1:]
    if line.endswith("|"):
        line = line[:-1]
    return [c.replace("\x01", "|").strip() for c in line.split("|")]


def parse_front_matter(text: str) -> tuple[dict[str, str], str]:
    """Split a leading '---' YAML block into {key: value} for a few scalar keys and the remaining body."""
    if not text.startswith("---"):
        return {}, text
    lines = text.split("\n")
    if lines[0].strip() != "---":
        return {}, text
    end = None
    for i in range(1, min(len(lines), 200)):
        if lines[i].strip() in ("---", "..."):
            end = i
            break
    if end is None:
        return {}, text
    meta: dict[str, str] = {}
    i = 1
    while i < end:
        m = re.match(r"^([A-Za-z_][\w-]*):\s*(.*)$", lines[i])
        i += 1
        if not m:
            continue
        key, val = m.group(1).lower(), m.group(2).strip()
        if val in (">", "|", ">-", "|-", ">+", "|+"):
            parts = []
            while i < end and (lines[i].startswith((" ", "\t")) or not lines[i].strip()):
                parts.append(lines[i].strip())
                i += 1
            val = " ".join(p for p in parts if p)
        if len(val) >= 2 and val[0] == val[-1] and val[0] in "'\"":
            val = val[1:-1]
        if key in ("title", "description", "name", "date", "created", "published", "summary"):
            meta[key] = norm_ws(val)
    return meta, "\n".join(lines[end + 1:])


def md_blocks(text: str) -> tuple[list[Block], dict[str, str]]:
    meta, text = parse_front_matter(text.lstrip("﻿").replace("\r\n", "\n").replace("\r", "\n"))
    text = COMMENT_RE.sub("", text)
    lines = text.split("\n")
    blocks: list[Block] = []
    para: list[str] = []

    def flush() -> None:
        if para:
            t = md_inline(" ".join(l.strip() for l in para))
            para.clear()
            if t and re.search(r"\w", t):
                blocks.append(("p", 0, t))

    i, n = 0, len(lines)
    while i < n:
        line = re.sub(r"^\s{0,3}(?:>\s?)+", "", lines[i]) if lines[i].lstrip().startswith(">") else lines[i]
        m = FENCE_RE.match(line)
        if m:
            flush()
            ch, ln = m.group(1)[0], len(m.group(1))
            close = re.compile(rf"^\s*{re.escape(ch)}{{{ln},}}\s*$")
            i += 1
            code: list[str] = []
            while i < n and not close.match(re.sub(r"^\s{0,3}(?:>\s?)+", "", lines[i])):
                code.append(lines[i])
                i += 1
            i += 1
            t = textwrap.dedent("\n".join(code)).strip("\n")
            t = re.sub(r"\n{3,}", "\n\n", "\n".join(l.rstrip() for l in t.split("\n"))).strip()
            if re.search(r"\w", t):
                blocks.append(("p", 0, t))
            continue
        stripped = line.strip()
        if not stripped:
            flush()
            i += 1
            continue
        hm = HTML_H_RE.match(line)
        if hm:
            flush()
            t = clean_heading(md_inline(hm.group(2)))
            if t:
                blocks.append(("h", int(hm.group(1)), t))
            i += 1
            continue
        am = ATX_RE.match(line)
        if am:
            flush()
            t = clean_heading(md_inline(am.group(2)))
            if t and re.search(r"\w", t):
                blocks.append(("h", len(am.group(1)), t))
            i += 1
            continue
        if para and re.match(r"^ {0,3}=+\s*$", line):
            t = clean_heading(md_inline(" ".join(l.strip() for l in para)))
            para.clear()
            if t:
                blocks.append(("h", 1, t))
            i += 1
            continue
        if HR_RE.match(line):
            if para and re.match(r"^ {0,3}-{2,}\s*$", line):
                t = clean_heading(md_inline(" ".join(l.strip() for l in para)))
                para.clear()
                if t:
                    blocks.append(("h", 2, t))
            else:
                flush()
            i += 1
            continue
        if REFDEF_RE.match(line):
            i += 1
            continue
        if "|" in line and i + 1 < n and "|" in lines[i + 1] and TABLE_SEP_RE.match(lines[i + 1]):
            flush()
            rows = [line]
            i += 2
            while i < n and lines[i].strip() and "|" in lines[i]:
                rows.append(lines[i])
                i += 1
            for r in rows:
                cells = [md_inline(c) for c in split_table_row(r)]
                row = " | ".join(c for c in cells if c)
                if re.search(r"\w", row):
                    blocks.append(("p", 0, row))
            continue
        lm = LIST_RE.match(line)
        if lm:
            flush()
            item = re.sub(r"^\[[ xX]\]\s+", "", lm.group(1))
            para.append(item)
            i += 1
            continue
        para.append(line)
        i += 1
    flush()
    return blocks, meta


# --------------------------------------------------------------------------- sections and chunks

@dataclasses.dataclass
class Section:
    path: list[str]
    paras: list[str]


def build_sections(blocks: list[Block], title: str, lead: list[str]) -> list[Section]:
    """Group blocks under their h1..h3 path. h4..h6 become ordinary paragraphs. The path drops a
    leading heading equal to the title (it carries nothing the title field does not)."""
    sections: list[Section] = []
    stack: list[tuple[int, str]] = []
    cur = Section([], list(lead))
    sections.append(cur)

    def eff_path() -> list[str]:
        p = [t for _, t in stack]
        if p and title and alnum_key(p[0]) == alnum_key(title):
            p = p[1:]
        return p

    for kind, level, text in blocks:
        if kind == "h" and level <= 3:
            while stack and stack[-1][0] >= level:
                stack.pop()
            stack.append((level, text))
            path = eff_path()
            if path or cur.path:  # an h1 that repeats the title continues the opening section
                cur = Section(path, [])
                sections.append(cur)
        else:
            cur.paras.append(text)
    return [s for s in sections if s.paras]


SENT_RE = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'(\[`])")


def pack(units: list[tuple[str, int]], limit: int, sep: str) -> list[tuple[str, int]]:
    """Greedy packing of (text, tokens) units into pieces of at most `limit` tokens (a unit larger than
    the limit stays alone). Token counts add up because the tokenizer splits on whitespace."""
    out: list[tuple[str, int]] = []
    cur: list[str] = []
    cur_n = 0
    for t, n in units:
        if cur and cur_n + n > limit:
            out.append((sep.join(cur), cur_n))
            cur, cur_n = [], 0
        cur.append(t)
        cur_n += n
    if cur:
        out.append((sep.join(cur), cur_n))
    return out


def split_word(word: str, cap: int, tok: Tok) -> list[tuple[str, int]]:
    """Cut one whitespace-free run (a minified line, a long punctuation run) at token boundaries."""
    enc = tok.t.encode(word, add_special_tokens=False)
    out: list[tuple[str, int]] = []
    for i in range(0, len(enc.offsets), cap):
        start = enc.offsets[i][0]
        end = enc.offsets[min(i + cap, len(enc.offsets)) - 1][1]
        piece = word[start:end]
        out.append((piece, tok.count(piece)))
    return out


def split_oversize(text: str, cap: int, tok: Tok) -> list[tuple[str, int]]:
    """Split one paragraph that alone exceeds the cap: by line (code) or sentence, then by word."""
    multiline = "\n" in text
    sep = "\n" if multiline else " "
    units = [u for u in (text.split("\n") if multiline else SENT_RE.split(text)) if u.strip()]
    counts = tok.counts(units)
    expanded: list[tuple[str, int]] = []
    for u, n in zip(units, counts):
        if n <= cap:
            expanded.append((u, n))
            continue
        words = u.split()
        wc = tok.counts(words)
        sized: list[tuple[str, int]] = []
        for w, c in zip(words, wc):
            sized.extend(split_word(w, cap, tok) if c > cap else [(w, c)])
        expanded.extend(pack(sized, cap, " "))
    total = sum(n for _, n in expanded)
    k = max(1, math.ceil(total / cap))
    target = min(cap, math.ceil(total / k))
    pieces = pack(expanded, target, sep)
    if len(pieces) > 1 and pieces[-1][1] < MIN_TOKENS and pieces[-2][1] + pieces[-1][1] <= cap:
        a, b = pieces[-2], pieces[-1]
        pieces[-2:] = [(a[0] + sep + b[0], a[1] + b[1])]
    return pieces


def chunk_sections(sections: list[Section], tok: Tok, cap: int = CAP_TOKENS) -> list[tuple[str, str, int]]:
    """-> [(heading, text, tokens)] with every chunk <= cap tokens (recounted on the final text)."""
    flat = [p for s in sections for p in s.paras]
    counts = tok.counts(flat)
    it = iter(counts)
    raw: list[tuple[str, str]] = []
    for s in sections:
        heading = HEADING_SEP.join(s.path)
        cur: list[str] = []
        cur_n = 0

        def flush() -> None:
            nonlocal cur, cur_n
            if cur:
                raw.append((heading, "\n\n".join(cur)))
            cur, cur_n = [], 0

        for p in s.paras:
            n = next(it)
            if n > cap:
                flush()
                for piece, _ in split_oversize(p, cap, tok):
                    raw.append((heading, piece))
                continue
            if cur and cur_n + n > cap:
                flush()
            cur.append(p)
            cur_n += n
        flush()
    final = tok.counts([t for _, t in raw])
    out: list[tuple[str, str, int]] = []
    for (h, t), n in zip(raw, final):
        if n > cap:  # additivity failed somewhere; split again rather than emit an oversize chunk
            for piece, pn in split_oversize(t, cap, tok):
                out.append((h, piece, tok.count(piece)))
        else:
            out.append((h, t, n))
    return out


# --------------------------------------------------------------------------- docs

@dataclasses.dataclass
class Doc:
    url: str
    title: str
    source: str
    section: str
    kind: str
    date: Optional[str]
    description: Optional[str]
    blocks: list[Block]
    lead: list[str] = dataclasses.field(default_factory=list)
    extra: dict[str, Any] = dataclasses.field(default_factory=dict)
    title_src: str = ""

    @property
    def doc_id(self) -> str:
        return doc_id_for(self.url)


def lead_paragraphs(cands: list[Optional[str]], blocks: list[Block]) -> list[str]:
    """Descriptions worth indexing as the opening paragraph: kept unless the body already says them."""
    body = alnum_key(" ".join(t for k, _, t in blocks if k == "p"))
    out: list[str] = []
    for c in cands:
        c = norm_ws(c or "")
        if not c or len(c) < 12:
            continue
        k = alnum_key(c)
        if k in body or any(k in alnum_key(o) or alnum_key(o) in k for o in out):
            continue
        out.append(c)
    return out


def doc_chunks(doc: Doc, tok: Tok) -> tuple[list[tuple[str, str, int]], int]:
    """-> (chunks of at least MIN_TOKENS, number of chunks dropped for being shorter)."""
    sections = build_sections(doc.blocks, doc.title, doc.lead)
    every = chunk_sections(sections, tok)
    chunks = [c for c in every if c[2] >= MIN_TOKENS]
    n_short = len(every) - len(chunks)
    if not chunks:
        # nothing in the body (scripted tool page, redirect stub): fall back to title plus description
        text = norm_ws(". ".join(x for x in (doc.title, doc.description) if x))
        n = tok.count(text) if text else 0
        if n >= MIN_TOKENS:
            chunks = [("", text, n)]
    return chunks, n_short


# --------------------------------------------------------------------------- austegard.com

def canon_site_url(url: str) -> str:
    """https://austegard.com/x/index.html -> https://austegard.com/x/ (how the site links its directories)."""
    p = urllib.parse.urlsplit(url)
    path = re.sub(r"/index\.html$", "/", p.path)
    return urllib.parse.urlunsplit((p.scheme, p.netloc, path, "", ""))


def norm_site_path(path: str) -> str:
    return re.sub(r"index\.html$", "", path)


def parse_sitemap(fetcher: Fetcher, url: str, depth: int = 0) -> Optional[list[str]]:
    r = fetcher.get(url)
    if r is None or r.status != 200:
        log(f"[sitemap] cannot read {url}: {None if r is None else r.status}")
        return None
    root = ET.fromstring(r.body)
    locs = [(e.text or "").strip() for e in root.iter() if e.tag.endswith("}loc") or e.tag == "loc"]
    locs = [u for u in locs if u]
    if root.tag.endswith("sitemapindex") and depth < 2:
        out: list[str] = []
        for u in locs:
            sub = parse_sitemap(fetcher, u, depth + 1)
            if sub is None:
                return None
            out.extend(sub)
        return out
    return locs


def readme_candidates(page_path: str) -> list[str]:
    """/x/name.html -> /x/name_README.md ; /x/dir/index.html -> /x/dir_README.md (what the site serves)."""
    if page_path.endswith("/index.html"):
        d = page_path[: -len("/index.html")]
        return [d + "_README.md"] if d else []
    if page_path.endswith(".html"):
        return [page_path[: -len(".html")] + "_README.md"]
    return []


TOOL_KIND_MAP = {"essay": "post"}
# The experiments repo's site; austegard.com/experiments/ until 2026-12-19, now redirect stubs.
EXPERIMENTS = "https://experiments.austegard.com/"
# The 2027 experiments repo (oaustegard/experiment27) serves its own pages, with the same sitemap.xml + pages.json.
EXPERIMENT_SITES = (EXPERIMENTS, "https://experiment27.austegard.com/")
EXPERIMENT_HOSTS = {urllib.parse.urlsplit(u).netloc for u in EXPERIMENT_SITES}


def experiment_pages(fetcher: Fetcher, stats: dict[str, Any]) -> dict[str, dict]:
    """Pages served at experiments.austegard.com, keyed by canonical URL: the entries of its pages.json
    (title, blurb, experiment, primary) for every URL in its sitemap.xml. Empty, with a note in stats,
    when either file is missing: the rest of the site still indexes."""
    out: dict[str, dict] = {}
    missing = []
    for site in EXPERIMENT_SITES:
        locs = parse_sitemap(fetcher, site + "sitemap.xml")
        r = fetcher.get(site + "pages.json")
        if locs is None or r is None or r.status != 200 or r.is_html:
            missing.append(site)
            log(f"[austegard] sitemap/pages.json unavailable; skipping {site}")
            continue
        meta = {canon_site_url(p["url"]): p for p in json.loads(r.body).get("pages", []) if not p.get("external")}
        out.update({canon_site_url(u): meta.get(canon_site_url(u), {}) for u in locs})
    stats["experiments"] = len(out) if not missing else f"{len(out)}; sitemap.xml or pages.json unavailable: {missing}"
    return out


def crawl_austegard(fetcher: Fetcher, limit: Optional[int]) -> tuple[list[Doc], dict[str, Any]]:
    stats: dict[str, Any] = {"skipped": [], "failed": [], "readmes": 0}
    urls = parse_sitemap(fetcher, SITE + "/sitemap.xml")
    if urls is None:
        stats["fatal"] = "sitemap unreadable"
        return [], stats
    # experiments.austegard.com is the oaustegard/experiments repo's own site: the user site's sitemap
    # does not list it. Its build (_lib/pages_site.py) writes a sitemap and a pages.json of titles and blurbs.
    exp_pages = experiment_pages(fetcher, stats)
    urls = urls + list(exp_pages)
    # tools.json: curated title, blurb, district, kind, added; keyed by path with index.html folded to '/'
    tr = fetcher.get(SITE + "/data/tools.json")
    tools: dict[str, dict] = {}
    districts: dict[str, dict] = {}
    if tr is not None and tr.status == 200:
        data = json.loads(tr.body)
        for t in data.get("tools", []):
            tools[norm_site_path(t["path"])] = t
        for d in data.get("districts", []):
            districts[norm_site_path(d["path"])] = d
    else:
        log("[austegard] tools.json unavailable; continuing without the join")
        stats["tools_json"] = None

    fetcher.allowed(SITE + "/")  # read robots.txt once before the workers need it
    todo: list[str] = []
    for u in sorted(set(urls)):
        p = urllib.parse.urlsplit(u)
        if p.netloc not in ({"austegard.com"} | EXPERIMENT_HOSTS) or not p.path.endswith((".html", "/")):
            stats["skipped"].append((u, "not html"))
        elif p.path == "/404.html":
            stats["skipped"].append((u, "404 page"))
        elif any(seg.startswith("_") for seg in p.path.split("/")):
            stats["skipped"].append((u, "template"))
        else:
            todo.append(u)
    if limit:
        todo = todo[:limit]

    def fetch_page(u: str) -> tuple[str, Optional[Response]]:
        return u, (fetcher.get(u) if fetcher.allowed(u) else Response(u, 403, "", b"", u))

    pages = fetcher.map(todo, fetch_page)
    docs: list[Doc] = []
    readme_jobs: list[tuple[Doc, str]] = []
    for u, r in pages:
        if r is None:
            stats["failed"].append(u)
            continue
        if r.status != 200 or not r.is_html:
            stats["skipped"].append((u, f"status {r.status} {r.content_type}"))
            continue
        p = urllib.parse.urlsplit(u)
        page = parse_html_page(r.text(), u, ["main#main", "main", "[role=main]", "article", "#app", "body"],
                               DROP_SELECTORS_AUSTEGARD)
        if page.robots_noindex:
            stats["skipped"].append((u, "noindex"))
            continue
        if page.redirect_to:
            stats["skipped"].append((u, f"moved to {page.redirect_to}"))
            stats.setdefault("moved", {})[u] = page.redirect_to
            continue
        on_site = p.netloc == "austegard.com"
        key = norm_site_path(p.path) if on_site else canon_site_url(u)  # tools.json names other hosts by full URL
        tool = tools.get(key) if on_site else None
        dist = districts.get(key)
        parts = [s for s in p.path.split("/") if s]
        kind, section = "page", (parts[0] if len(parts) > 1 else "site")
        title, title_src = page.title, page.title_src
        blurb: Optional[str] = None
        date = page.date
        extra: dict[str, Any] = {}
        if tool:
            kind = TOOL_KIND_MAP.get(tool["kind"], "tool")
            section = tool.get("district") or section
            blurb = tool.get("blurb")
            date = tool.get("added") or date
            extra["tool_kind"] = tool["kind"]
            if tool["kind"] == "redirect":
                stats["skipped"].append((u, "redirect stub"))
                continue
            if tool.get("title"):
                title, title_src = tool["title"], "tools.json"
        elif dist:
            section = dist["slug"]
            blurb = dist.get("blurb")
            if dist.get("title"):
                title, title_src = dist["title"], "tools.json"
        elif parts and parts[0] == "blog" and len(parts) > 1:
            kind, section = "post", "blog"
        elif canon_site_url(u) in exp_pages and parts:
            e = exp_pages[canon_site_url(u)]
            kind, section, blurb = "experiment", "experiments", e.get("blurb") or None
            extra["experiment"] = e.get("experiment", "")
            if e.get("primary") and e.get("title"):
                title, title_src = e["title"], "experiments/pages.json"
        description = blurb or page.description
        doc = Doc(canon_site_url(u), title, "austegard.com", section, kind, date, description, page.blocks,
                  extra=extra, title_src=title_src)
        doc.lead = lead_paragraphs([blurb, page.description], page.blocks)
        docs.append(doc)
        if tool:
            for cand in readme_candidates(p.path):
                readme_jobs.append((doc, SITE + cand))

    def fetch_readme(job: tuple[Doc, str]) -> tuple[Doc, str, Optional[Response]]:
        return job[0], job[1], fetcher.get(job[1])

    for doc, ru, r in fetcher.map(readme_jobs, fetch_readme):
        if r is None:
            stats["failed"].append(ru)
            continue
        if r.status != 200 or r.is_html:
            continue  # the site serves its 404 page as text/html: no README here
        blocks, fm = md_blocks(r.text())
        doc.blocks = doc.blocks + blocks
        doc.extra["readme"] = ru
        stats["readmes"] += 1
    docs.sort(key=lambda d: d.url)
    return docs, stats


# --------------------------------------------------------------------------- muninn.austegard.com

def muninn_links(page_url: str, html_text: str) -> list[str]:
    soup = prepare_soup(html_text)
    root = soup.select_one("main") or soup.body or soup
    for sel in ("nav", "footer", ".back-link", "muninn-search"):
        for el in root.select(sel):
            el.decompose()
    out: list[str] = []
    for a in root.find_all("a", href=True):
        href = str(a["href"]).strip()
        if not href or href.startswith(("mailto:", "javascript:", "#")):
            continue
        u = urllib.parse.urldefrag(urllib.parse.urljoin(page_url, href))[0]
        p = urllib.parse.urlsplit(u)
        if p.netloc != "muninn.austegard.com":
            continue
        path = p.path
        if not any(path.startswith(pre) for pre in MUNINN_INDEXES):
            continue
        if path in MUNINN_INDEXES or path.endswith((".xml", ".json", ".png", ".jpg", ".svg", ".pdf", ".md")):
            continue
        out.append(canon_muninn_url(urllib.parse.urlunsplit((p.scheme, p.netloc, path, "", ""))))
    return out


def canon_muninn_url(u: str) -> str:
    return re.sub(r"/index\.html$", "/", u)


def muninn_section(path: str) -> str:
    for pre in MUNINN_INDEXES:
        if path.startswith(pre):
            return pre.strip("/")
    return "resume" if path == "/resume.html" else "site"


def crawl_muninn(fetcher: Fetcher, limit: Optional[int], moved_here: Iterable[str] = ()) -> tuple[list[Doc], dict[str, Any]]:
    """moved_here: targets of redirect stubs on austegard.com; those on this site are crawled even when
    no index page links them."""
    stats: dict[str, Any] = {"skipped": [], "failed": [], "index_links": {}}
    if not fetcher.allowed(MUNINN + "/blog/"):
        stats["fatal"] = "robots.txt disallows"
        return [], stats
    index_pages = fetcher.map([MUNINN + p for p in MUNINN_INDEXES], lambda u: (u, fetcher.get(u)))
    urls: dict[str, None] = {}
    for u, r in index_pages:
        if r is None or r.status != 200:
            stats["failed"].append(u)
            continue
        links = muninn_links(u, r.text())
        stats["index_links"][u] = len(links)
        for l in links:
            urls.setdefault(l)
    for extra in MUNINN_EXTRA:
        urls.setdefault(MUNINN + extra)
    added = 0
    for target in moved_here:
        p = urllib.parse.urlsplit(target)
        if p.netloc == "muninn.austegard.com" and any(p.path.startswith(pre) for pre in MUNINN_INDEXES) \
                and p.path not in MUNINN_INDEXES:
            u = canon_muninn_url(urllib.parse.urlunsplit((p.scheme, p.netloc, p.path, "", "")))
            if u not in urls:
                urls[u] = None
                added += 1
    stats["added_from_moved"] = added
    todo = sorted(urls)
    if limit:
        todo = todo[:limit]
    pages = fetcher.map(todo, lambda u: (u, fetcher.get(u) if fetcher.allowed(u) else Response(u, 403, "", b"", u)))
    docs: list[Doc] = []
    for u, r in pages:
        if r is None:
            stats["failed"].append(u)
            continue
        if r.status != 200 or not r.is_html:
            stats["skipped"].append((u, f"status {r.status} {r.content_type}"))
            continue
        p = urllib.parse.urlsplit(u)
        page = parse_html_page(r.text(), u, ["article", "main", "[role=main]", "body"], (".post-meta",),
                               date_selectors=(".post-meta", ".date", ".meta", "header"))
        if page.robots_noindex:
            stats["skipped"].append((u, "noindex"))
            continue
        section = muninn_section(p.path)
        kind = {"blog": "post", "perch": "post", "scratch": "page", "references": "doc"}.get(section, "page")
        doc = Doc(u, page.title, "muninn", section, kind, page.date, page.description, page.blocks,
                  title_src=page.title_src)
        doc.lead = lead_paragraphs([page.description], page.blocks)
        docs.append(doc)
    docs.sort(key=lambda d: d.url)
    return docs, stats


# --------------------------------------------------------------------------- repos

REPO_META_KEYS = ("description", "topics", "language", "archived", "default_branch", "pushed_at")


def parse_repo_index(path: Path) -> list[dict[str, Any]]:
    """docs/repo-index.md table -> repo meta dicts (fork/private flags and descriptions only)."""
    out = []
    for line in path.read_text(encoding="utf-8").splitlines():
        m = re.match(r"^\|\s*`oaustegard/([^`]+)`\s*\|\s*(F?)\s*\|\s*(P?)\s*\|\s*([\d.]*)\s*\|\s*([^|]*)\|\s*(.*?)\s*\|?\s*$", line)
        if not m:
            continue
        out.append({"name": m.group(1), "fork": m.group(2) == "F", "private": m.group(3) == "P",
                    "size": int(m.group(4)) if m.group(4).isdigit() else None,
                    "description": m.group(6) or None})
    return out


def load_repo_meta(path: Path) -> dict[str, dict[str, Any]]:
    if path.suffix == ".md":
        items: Any = parse_repo_index(path)
    else:
        items = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(items, dict):
        items = [{"name": k, **v} for k, v in items.items()]
    return {i["name"]: i for i in items}


def repo_record(api: dict[str, Any]) -> dict[str, Any]:
    return {k: api.get(k) for k in REPO_META_KEYS}


def github_list_repos(fetcher: Fetcher) -> Optional[list[dict[str, Any]]]:
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    else:
        log("[repos] no GITHUB_TOKEN: listing unauthenticated (rate limit 60/h)")
    repos: list[dict[str, Any]] = []
    page = 1
    while True:
        url = f"https://api.github.com/users/{GITHUB_USER}/repos?type=owner&per_page=100&page={page}"
        r = fetcher.get(url, headers=headers, use_cache=False)
        if r is None or r.status != 200:
            log(f"[repos] repo listing failed at page {page}: {None if r is None else r.status}")
            return None
        batch = json.loads(r.body)
        repos.extend(batch)
        if len(batch) < 100:
            return repos
        page += 1


def run_git(args: list[str], cwd: Optional[Path] = None, timeout: int = 900) -> Optional[str]:
    env = dict(os.environ, GIT_TERMINAL_PROMPT="0")
    try:
        r = subprocess.run(["git", *args], cwd=cwd, env=env, capture_output=True, text=True, timeout=timeout)
    except (subprocess.TimeoutExpired, OSError) as e:
        log(f"[git] {' '.join(args[:3])}: {type(e).__name__}")
        return None
    if r.returncode != 0:
        log(f"[git] {' '.join(args[:3])} failed: {r.stderr.strip()[:300]}")
        return None
    return r.stdout


def clone_sparse_md(name: str, dest_root: Path) -> Optional[Path]:
    dest = dest_root / name
    if dest.exists():
        shutil.rmtree(dest)
    url = f"https://github.com/{GITHUB_USER}/{name}.git"
    if run_git(["clone", "--depth", "1", "--filter=blob:none", "--no-checkout", "--quiet", url, str(dest)]) is None:
        return None
    if run_git(["sparse-checkout", "set", "--no-cone", "*.md"], cwd=dest) is None:
        return None
    if run_git(["checkout", "--quiet"], cwd=dest) is None:
        return None
    return dest


def md_files(repo_dir: Path, skip_name: Optional[re.Pattern] = None) -> tuple[list[str], dict[str, int]]:
    """Relative paths of eligible markdown files, shallowest first, capped per repo. `skip_name` drops more file names."""
    found: list[str] = []
    skipped = {"too_big": 0, "skip_dir": 0, "over_cap": 0, "skip_name": 0}
    for root, dirs, files in os.walk(repo_dir):
        keep = []
        for d in dirs:
            if d.lower() in MD_SKIP_DIRS:
                if d != ".git":
                    skipped["skip_dir"] += sum(1 for _ in Path(root, d).rglob("*.md"))
            else:
                keep.append(d)
        dirs[:] = sorted(keep)
        for f in sorted(files):
            if not f.endswith(".md"):
                continue
            full = os.path.join(root, f)
            if os.path.islink(full):
                continue
            if f.lower() in MD_SKIP_FILES or (skip_name is not None and skip_name.search(f)):
                skipped["skip_name"] += 1
                continue
            depth = len(Path(os.path.relpath(os.path.join(root, f), repo_dir)).parts)
            if depth > MD_MAX_DEPTH and f.lower() not in MD_DEEP_KEEP:
                skipped["skip_dir"] += 1
                continue
            if os.path.getsize(full) >= MD_MAX_BYTES:
                skipped["too_big"] += 1
                continue
            found.append(os.path.relpath(full, repo_dir).replace(os.sep, "/"))
    found.sort(key=lambda p: (p.count("/"), p))
    if len(found) > MD_MAX_FILES_PER_REPO:
        skipped["over_cap"] = len(found) - MD_MAX_FILES_PER_REPO
        found = found[:MD_MAX_FILES_PER_REPO]
    return found, skipped


def local_branch(repo_dir: Path) -> Optional[str]:
    out = run_git(["symbolic-ref", "--short", "HEAD"], cwd=repo_dir)
    return out.strip() if out else None


def local_commit_date(repo_dir: Path) -> Optional[str]:
    out = run_git(["log", "-1", "--format=%cI"], cwd=repo_dir)
    return out.strip() if out else None


def repo_doc_kind(repo: str, rel: str) -> str:
    base = rel.rsplit("/", 1)[-1].lower()
    if repo == "experiments":
        return "experiment"
    if base == "skill.md":
        return "skill"
    if base.startswith("readme"):
        return "readme"
    return "doc"


def repo_doc_title(rel: str, repo: str, blocks: list[Block], fm: dict[str, str]) -> tuple[str, str]:
    if fm.get("title"):
        return fm["title"], "front matter"
    for k, lvl, t in blocks:
        if k == "h" and lvl == 1:
            return t, "h1"
    if fm.get("name"):
        return fm["name"], "front matter"
    parts = rel.split("/")
    stem = re.sub(r"\.md$", "", parts[-1], flags=re.I)
    if stem.lower() in ("readme", "index", "skill"):
        return humanize_slug(parts[-2] if len(parts) > 1 else repo), "path"
    return humanize_slug(stem), "path"


def repo_docs(repo: str, repo_dir: Path, meta: dict[str, Any], stats: dict[str, Any]) -> list[Doc]:
    branch = meta.get("default_branch") or local_branch(repo_dir) or "HEAD"
    files, skipped = md_files(repo_dir, SITE_REPO_SKIP.get(repo))
    for k, v in skipped.items():
        stats.setdefault("skipped_files", {}).setdefault(repo, {})[k] = v
    docs: list[Doc] = []
    repo_meta = {"name": repo, **{k: meta.get(k) for k in REPO_META_KEYS}}
    repo_meta["default_branch"] = branch
    for rel in files:
        raw = (repo_dir / rel).read_bytes()
        if b"\x00" in raw[:4096]:
            continue
        blocks, fm = md_blocks(raw.decode("utf-8", errors="replace"))
        if not blocks:
            continue
        title, title_src = repo_doc_title(rel, repo, blocks, fm)
        date = to_iso_date(fm.get("date") or fm.get("created") or fm.get("published")) or \
            to_iso_date(rel.rsplit("/", 1)[-1])
        description = fm.get("description") or fm.get("summary") or meta.get("description")
        url = f"https://github.com/{GITHUB_USER}/{repo}/blob/{urllib.parse.quote(branch, safe='/')}/{urllib.parse.quote(rel, safe='/')}"
        doc = Doc(url, title, "repo", repo, repo_doc_kind(repo, rel), date, description, blocks,
                  extra={"repo": repo_meta, "path": rel}, title_src=title_src)
        own = fm.get("description") or fm.get("summary")
        doc.lead = lead_paragraphs([own], blocks) if own else []
        docs.append(doc)
    return docs


def disambiguate_titles(docs: list[Doc]) -> None:
    """Titles that several files of one repo share ("Results", "Run 01") get their directory in front."""
    counts: dict[tuple[str, str], int] = {}
    for d in docs:
        k = (d.section, d.title.lower())
        counts[k] = counts.get(k, 0) + 1
    for d in docs:
        if counts[(d.section, d.title.lower())] >= 2:
            label = "/".join(d.extra["path"].split("/")[:-1][-2:]) or d.section
            d.title = f"{label} / {d.title}"


def crawl_repos(args: argparse.Namespace, fetcher: Fetcher) -> tuple[list[Doc], dict[str, Any]]:
    stats: dict[str, Any] = {"skipped": [], "failed": [], "repos": {}}
    meta: dict[str, dict[str, Any]] = {}
    dirs: dict[str, Path] = {}
    cleanup: Optional[Path] = None

    if args.github_api:
        listing = github_list_repos(fetcher)
        if listing is None:
            stats["fatal"] = "repo listing failed"
            return [], stats
        for r in listing:
            if r.get("fork") or r.get("private") or r["name"] in SKIP_REPOS or r.get("size") == 0:
                why = ("fork" if r.get("fork") else "private" if r.get("private")
                       else "site" if r["name"] in SKIP_REPOS else "empty")
                stats["skipped"].append((r["name"], why))
                continue
            meta[r["name"]] = repo_record(r)
        base = Path(args.clone_dir) if args.clone_dir else Path(tempfile.mkdtemp(prefix="site-search-repos-"))
        if not args.clone_dir:
            cleanup = base
        base.mkdir(parents=True, exist_ok=True)
        names = sorted(meta)
        if args.limit:
            names = names[: args.limit]
        with cf.ThreadPoolExecutor(max_workers=MAX_CONCURRENCY) as ex:
            for name, d in zip(names, ex.map(lambda n: clone_sparse_md(n, base), names)):
                if d is None:
                    stats["failed"].append(name)
                else:
                    dirs[name] = d
    else:
        root = Path(args.repos_dir)
        meta_path = Path(args.repo_meta) if args.repo_meta else root / "repo-meta.json"
        listed: Optional[dict[str, dict[str, Any]]] = load_repo_meta(meta_path) if meta_path.exists() else None
        if listed is None:
            log(f"[repos] no repo metadata at {meta_path}: every directory is treated as a public original repo")
        for d in sorted(p for p in root.iterdir() if p.is_dir() and (p / ".git").exists()):
            name = d.name
            if name in SKIP_REPOS:
                stats["skipped"].append((name, "site"))
                continue
            m = listed.get(name) if listed is not None else {"name": name}
            if m is None:
                stats["skipped"].append((name, "not in repo metadata"))
                continue
            if m.get("fork") or m.get("private"):
                stats["skipped"].append((name, "fork" if m.get("fork") else "private"))
                continue
            rec = repo_record(m)
            if not rec.get("pushed_at"):
                rec["pushed_at"] = local_commit_date(d)
            meta[name] = rec
            dirs[name] = d.resolve()
        if args.limit:
            for n in sorted(dirs)[args.limit:]:
                dirs.pop(n)

    docs: list[Doc] = []
    for name in sorted(dirs):
        d = repo_docs(name, dirs[name], meta[name], stats)
        disambiguate_titles(d)
        stats["repos"][name] = len(d)
        docs.extend(d)
    if cleanup is not None:
        shutil.rmtree(cleanup, ignore_errors=True)
    docs.sort(key=lambda d: (d.section, d.url))
    return docs, stats


# --------------------------------------------------------------------------- assembly and output

def build(docs: list[Doc], tok: Tok, seen: set[str], stats: dict[str, Any]) -> tuple[list[dict], list[dict]]:
    records: list[dict] = []
    entries: list[dict] = []
    for doc in docs:
        n_dup = 0
        kept: list[tuple[str, str, int]] = []
        chunks, n_short = doc_chunks(doc, tok)
        stats["dropped_short"] = stats.get("dropped_short", 0) + n_short
        for h, t, n in chunks:
            if t in seen:
                n_dup += 1
                continue
            seen.add(t)
            kept.append((h, t, n))
        stats["dropped_dup"] = stats.get("dropped_dup", 0) + n_dup
        if not kept:
            stats.setdefault("empty_docs", []).append(doc.url)
            continue
        if not doc.title:
            slug = urllib.parse.urlsplit(doc.url).path.rstrip("/").rsplit("/", 1)[-1] or doc.section
            doc.title, doc.title_src = humanize_slug(slug), "slug"
        stats.setdefault("title_src", {}).setdefault(doc.source, {}).setdefault(doc.title_src or "none", 0)
        stats["title_src"][doc.source][doc.title_src or "none"] += 1
        did = doc.doc_id
        for i, (h, t, n) in enumerate(kept):
            records.append({
                "chunk_id": f"{did}:{i:03d}", "doc_id": did, "url": doc.url, "title": doc.title,
                "heading": h, "text": t, "source": doc.source, "section": doc.section, "kind": doc.kind,
                "date": doc.date, "tokens": n,
            })
        entry: dict[str, Any] = {
            "doc_id": did, "url": doc.url, "title": doc.title, "source": doc.source, "section": doc.section,
            "kind": doc.kind, "date": doc.date, "description": doc.description, "n_chunks": len(kept),
        }
        entry.update(doc.extra)
        entries.append(entry)
    return records, entries


def write_gz_jsonl(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "wb") as raw, gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0) as gz:
        for r in rows:
            gz.write((json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8"))
    tmp.replace(path)


def pct(vals: list[int], q: float) -> float:
    s = sorted(vals)
    return s[min(len(s) - 1, int(round(q * (len(s) - 1))))]


def summary(records: list[dict], entries: list[dict]) -> str:
    lines = []
    by_src: dict[str, list[int]] = {}
    for r in records:
        by_src.setdefault(r["source"], []).append(r["tokens"])
    docs_by_src: dict[str, int] = {}
    for e in entries:
        docs_by_src[e["source"]] = docs_by_src.get(e["source"], 0) + 1
    lines.append(f"{'source':<14}{'docs':>7}{'chunks':>9}")
    for s in sorted(by_src):
        lines.append(f"{s:<14}{docs_by_src.get(s, 0):>7}{len(by_src[s]):>9}")
    lines.append(f"{'total':<14}{len(entries):>7}{len(records):>9}")
    toks = [r["tokens"] for r in records]
    if toks:
        lines.append(f"tokens/chunk  min {min(toks)}  p50 {pct(toks, .5)}  p95 {pct(toks, .95)}  max {max(toks)}  "
                     f"mean {statistics.mean(toks):.1f}")
    lines.append(f"docs with empty title: {sum(1 for e in entries if not e['title'])}")
    return "\n".join(lines)


def main(argv: Optional[list[str]] = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    g = ap.add_argument_group("stages (pick any)")
    g.add_argument("--sites", action="store_true", help="austegard.com and muninn.austegard.com (both live crawls)")
    g.add_argument("--austegard", action="store_true", help="austegard.com only")
    g.add_argument("--muninn", action="store_true", help="muninn.austegard.com only")
    g.add_argument("--github-api", action="store_true",
                   help="repos: list public non-fork repos with the GitHub API (GITHUB_TOKEN) and clone each sparse")
    g.add_argument("--repos-dir", metavar="DIR",
                   help="repos: read already-cloned repos from DIR/<name>/ (metadata from --repo-meta)")
    ap.add_argument("--repo-meta", metavar="FILE",
                    help="repo metadata for --repos-dir: JSON list/dict like the API's repo objects, or "
                         "docs/repo-index.md (default: DIR/repo-meta.json)")
    ap.add_argument("--clone-dir", metavar="DIR", help="where --github-api clones go (default: a temp dir, removed after)")
    ap.add_argument("--out", required=True, metavar="FILE.jsonl.gz", help="chunk records, gzip JSONL")
    ap.add_argument("--docs-out", metavar="FILE", help="docs.json (default: docs.json next to --out)")
    ap.add_argument("--cache-dir", metavar="DIR", help="cache HTTP responses on disk (development; skips the network on reruns)")
    ap.add_argument("--tokenizer", metavar="tokenizer.json", help="use this tokenizer file instead of minishlab/shimmer")
    ap.add_argument("--limit", type=int, metavar="N", help="development: at most N pages / repos per stage")
    ap.add_argument("--max-fail-rate", type=float, default=0.02,
                    help="exit 2 without writing when more than this share of a stage's fetches failed (default 0.02)")
    ap.add_argument("--stats-out", metavar="FILE", help="write the run statistics as JSON")
    args = ap.parse_args(argv)

    do_aus = args.sites or args.austegard
    do_mun = args.sites or args.muninn
    do_repos = bool(args.github_api or args.repos_dir)
    if args.github_api and args.repos_dir:
        ap.error("--github-api and --repos-dir are alternatives")
    if not (do_aus or do_mun or do_repos):
        ap.error("pick at least one stage: --sites, --austegard, --muninn, --github-api or --repos-dir")

    out = Path(args.out)
    docs_out = Path(args.docs_out) if args.docs_out else out.parent / "docs.json"
    fetcher = Fetcher(Path(args.cache_dir) if args.cache_dir else None)
    tok = load_tokenizer(args.tokenizer)

    all_stats: dict[str, Any] = {}
    stage_docs: list[tuple[str, list[Doc]]] = []
    bad = False
    for name, enabled, fn in (
        ("austegard", do_aus, lambda: crawl_austegard(fetcher, args.limit)),
        ("muninn", do_mun, lambda: crawl_muninn(
            fetcher, args.limit, list(all_stats.get("austegard", {}).get("moved", {}).values()))),
        ("repos", do_repos, lambda: crawl_repos(args, fetcher)),
    ):
        if not enabled:
            continue
        t0 = time.time()
        docs, st = fn()
        attempted = len(docs) + len(st["failed"])
        rate = len(st["failed"]) / attempted if attempted else 1.0
        st["fail_rate"] = round(rate, 4)
        log(f"[{name}] {len(docs)} docs, {len(st['failed'])} failed, {len(st['skipped'])} skipped "
            f"in {time.time() - t0:.0f}s")
        if st.get("fatal") or rate > args.max_fail_rate:
            log(f"[{name}] FAILED: {st.get('fatal') or f'fail rate {rate:.1%} > {args.max_fail_rate:.1%}'}")
            bad = True
        all_stats[name] = st
        stage_docs.append((name, docs))
    if bad:
        log("not writing outputs (a stage failed); fix the cause or rerun")
        return 2

    seen: set[str] = set()
    records: list[dict] = []
    entries: list[dict] = []
    for name, docs in stage_docs:
        r, e = build(docs, tok, seen, all_stats[name])
        records.extend(r)
        entries.extend(e)
    # the invariant the consumers rely on, checked on the bytes we are about to write
    over = [r["chunk_id"] for r in records if r["tokens"] > CAP_TOKENS]
    if over:
        log(f"BUG: {len(over)} chunks over {CAP_TOKENS} tokens, e.g. {over[:3]}")
        return 3
    write_gz_jsonl(out, records)
    docs_out.parent.mkdir(parents=True, exist_ok=True)
    docs_out.write_text("[\n" + ",\n".join(json.dumps(e, ensure_ascii=False) for e in entries) + "\n]\n", encoding="utf-8")
    all_stats["summary"] = summary(records, entries)
    print(all_stats["summary"])
    for name, st in all_stats.items():
        if isinstance(st, dict) and st.get("empty_docs"):
            log(f"[{name}] {len(st['empty_docs'])} docs had no chunk of >= {MIN_TOKENS} tokens and were left out")
    if args.stats_out:
        Path(args.stats_out).write_text(json.dumps(all_stats, indent=1, default=str) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
