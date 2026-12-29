#!/usr/bin/env python3
"""
build_tools.py: generate the tool lists from the pages on disk and data/tool-notes.json.

Site rule: drop a file in and it appears. Every tool page found in a district
directory is listed; data/tool-notes.json only adds the curated title, blurb,
featured flag, kind and the date the page was added ("added", YYYY-MM-DD).
Each row shows the page's og:image as a thumbnail when it has one. A page without a note falls back to its <title>, its
meta description, then the first plain paragraph of its README, and the script
warns "no curated note for <path>".

Discovery, per district directory (see "dirs" in the notes file):
  *.html except index.html, plus subdirectories that contain an index.html.
  /found/generator.html belongs to the etc district (dirs: etc, found).
  A district may also list pages hosted elsewhere under "external" (href, title,
  blurb, optional featured, kind, source, image, tags), or name a JSON file of them in
  "externalFile" ({"pages": [...]}, same fields). The Experiments district reads
  data/experiments.json, which scripts/sync_experiments.py copies from
  experiments.austegard.com/pages.json; its page is that generated index in the
  oaustegard/experiments repo, so "pageElsewhere": true tells this script not to
  write a district page. No network access at build time.

Facets, the cross-cutting half of the catalogue: a district is where a page lives
(one per page, a directory on disk), a facet is what it is about (any number per
page). A page declares its own subjects in <meta name="tags" content="a, b, c">,
an experiment page in the experiments repo's pages.json. The facets themselves are
declared in scripts/site-search/labels.yml, the search's own curated vocabulary: a
label with a "facet" key surfaces as a facet, and a page's tag reaches it by matching
that label's name or one of its aliases, or a label under it. There is no second
vocabulary to keep in step, and no model at build time: the match is the declarative
half of what catalog.py does, exact on the tag text alone. A tag that matches no label
is still a search tag, not an error; --tags lists the ones worth an alias. Every facet
with at least one page gets /facets/<key>/, written whole by this script, and /facets/
lists them, in order of how many pages they hold. With no label carrying a facet,
nothing here changes: the facet fields are left out of data/tools.json and no facet
page is written.

Dates: "added" in the notes is the date of the page's first commit (renames
followed, copies not; see git_added). A page without one gets its git date, with a warning; in a shallow
checkout (CI) that is the oldest commit fetched, which for a page committed in
the push being built is the right day. A page git does not know gets no date
and sorts as the newest. --stamp-dates writes the git dates of every page that
has none into data/tool-notes.json; run it in a full clone (git fetch --unshallow).

Writes:
  data/tools.json       compact list for search: districts, facets and tools
  index.html            <!--gen:districts--> (district cards), <!--gen:total-->
  tools.html            <!--gen:hub--> (jump list and districts), <!--gen:total-->
  <district>/index.html <!--gen:blurb-->, <!--gen:tools--> (place-list rows),
                        <!--gen:readmes--> (links to the READMEs on GitHub)
  facets/index.html     whole file: a card per facet
  facets/<key>/index.html  whole file: the pages carrying that facet
Only the text between a marker pair changes in the files that have markers; the
facet pages have none and are written whole, as blog/index.html is.

Usage (from the repo root):
  python3 scripts/build_tools.py            write everything
  python3 scripts/build_tools.py --check    exit 1 and list stale files, write nothing
  python3 scripts/build_tools.py --dry-run  list what would change, write nothing
  python3 scripts/build_tools.py --stamp-dates  fill missing "added" dates in the notes from git

Standard library only. Deterministic and idempotent.
"""

import json
import re
import subprocess
import sys
from html import escape, unescape
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent.parent
NOTES = ROOT / "data" / "tool-notes.json"
LABELS = ROOT / "scripts" / "site-search" / "labels.yml"
FACET_DIR = ROOT / "facets"
OUT_JSON = ROOT / "data" / "tools.json"
REPO_BLOB = "https://github.com/oaustegard/oaustegard.github.io/blob/main/"
SITE_SUFFIX = " | Oskar Austegard"
SITE_ORIGIN = "https://austegard.com"
DEFAULT_PLACES = 5


# ── helpers ────────────────────────────────────────────────────────

def esc(s):
    """Escape text content."""
    return escape(s, quote=False)


def esc_attr(s):
    return escape(s, quote=True)


def href(path):
    if path.startswith(("https://", "http://")):
        return path
    return quote(path, safe="/-_.~%")


def sort_key(title):
    """Alphabetical, case-insensitive, ignoring leading punctuation."""
    t = re.sub(r"^[^0-9A-Za-z]+", "", title)
    return (t.casefold(), title.casefold())


def humanize(stem):
    words = re.sub(r"[-_]+", " ", stem).strip()
    return words[:1].upper() + words[1:]


def trim_blurb(text, limit=110):
    """One short plain line: the first sentence if it fits, else cut at a word."""
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) <= limit:
        return text
    m = re.match(r"(.{20,%d}?[.!?])(\s|$)" % limit, text)
    if m:
        return m.group(1)
    cut = text[:limit].rsplit(" ", 1)[0].rstrip(",;:- ")
    return cut + "…"


class HeadMeta(HTMLParser):
    """<title>, meta description, og:image and meta tags of a page."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title = ""
        self.description = ""
        self.image = ""
        self.tags = ""
        self._in_title = False
        self._done = False

    def handle_starttag(self, tag, attrs):
        if tag == "body":
            self._done = True
        if self._done:
            return
        a = dict(attrs)
        if tag == "title":
            self._in_title = True
        elif tag == "meta":
            name = (a.get("name") or a.get("property") or "").lower()
            if name in ("description", "og:description") and a.get("content") and not self.description:
                self.description = a["content"]
            elif name == "og:image" and a.get("content") and not self.image:
                self.image = a["content"]
            elif name == "tags" and a.get("content") and not self.tags:
                self.tags = a["content"]

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False

    def handle_data(self, data):
        if self._in_title and not self._done:
            self.title += data


def read_page_meta(file):
    """Title, description, local og:image and declared tags of a page."""
    p = HeadMeta()
    try:
        p.feed(file.read_text(encoding="utf-8", errors="replace"))
    except Exception:
        pass
    title = re.sub(r"\s+", " ", p.title).strip()
    if title.endswith(SITE_SUFFIX):
        title = title[: -len(SITE_SUFFIX)].strip()
    return title, re.sub(r"\s+", " ", p.description).strip(), local_image(p.image), clean_tags(p.tags)


def clean_tags(value):
    """A <meta name="tags"> content string as a list: comma-separated, lowercased, in order,
    no repeats. A list (from a JSON file) is cleaned the same way."""
    parts = value if isinstance(value, list) else str(value or "").split(",")
    out = []
    for t in parts:
        t = re.sub(r"\s+", " ", str(t)).strip().lower()
        if t and t not in out:
            out.append(t)
    return out


def local_image(url):
    """An og:image on this site as a root-relative path, so the lists load it from the same origin."""
    url = (url or "").strip()
    return url[len(SITE_ORIGIN):] if url.startswith(SITE_ORIGIN + "/") else url


def readme_for(root_dir, entry):
    """Path of the README that belongs to a tool, or None."""
    if entry["is_dir"]:
        cand = root_dir / entry["name"] / "README.md"
    else:
        cand = root_dir / (entry["stem"] + "_README.md")
    return cand if cand.is_file() else None


def readme_paragraph(readme):
    """First plain paragraph of a README (no headings, badges, lists, links-only lines)."""
    if readme is None:
        return ""
    para = []
    in_code = False
    for raw in readme.read_text(encoding="utf-8", errors="replace").splitlines():
        line = raw.strip()
        if line.startswith("```"):
            in_code = not in_code
            continue
        if in_code:
            continue
        if not line:
            if para:
                break
            continue
        if re.match(r"^(#|>|[-*+] |\d+[.)] |\||!\[|<|\*\*\[|\[)", line) or set(line) <= set("-=_* "):
            if para:
                break
            continue
        para.append(line)
    text = " ".join(para)
    text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"[*_`]+", "", text)
    return text.strip()


# ── data ───────────────────────────────────────────────────────────

def load_notes():
    try:
        data = json.loads(NOTES.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        sys.exit("build_tools: cannot read %s: %s" % (NOTES, e))
    if not data.get("districts"):
        sys.exit("build_tools: %s has no districts" % NOTES)
    return data


LABEL_WORD = re.compile(r"[a-z0-9]+(?:[-\'][a-z0-9]+)*")
LABEL_SCALAR = re.compile(r'"([^"\\\\]*)"$|([A-Za-z0-9][\w.\'&/+-]*(?: [\w.\'&/+-]+)*)$')
LABEL_FLOW = re.compile(r'\[\s*(".*")?\s*\]$')


def label_norm(s):
    """A tag or label text as catalog.py normalises it, so both match the same strings."""
    return " ".join(LABEL_WORD.findall(s.lower().replace("\u2019", "'")))


def read_labels():
    """labels.yml as a list of dicts, in file order.

    A deliberately small reader for the one shape that file has: `labels:` and then a
    `- id: <slug>` block per label whose other lines are `  key: <scalar>` or
    `  key: ["one", "two"]`. Anything else stops the build instead of being guessed at,
    so a new kind of line there is a loud failure and never a silently dropped label.
    catalog.py reads the same file with a real YAML parser; this one is the stdlib half,
    because the listing build has no third-party dependencies."""
    def fail(n, line, why):
        sys.exit("build_tools: %s line %d: %s\n  %s" % (LABELS, n, why, line))
    out, started = [], False
    for n, raw in enumerate(LABELS.read_text(encoding="utf-8").splitlines(), 1):
        line = raw.rstrip()
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if line == "labels:":
            started = True
            continue
        if not started:
            fail(n, line, "expected the file to open with `labels:`")
        if line.startswith("- id: "):
            out.append({"id": line[6:].strip(), "aliases": [], "parent": None})
            continue
        m = re.match(r"  ([a-z_]+): (.*)$", line)
        if not m or not out:
            fail(n, line, "expected `- id: <slug>` or `  <key>: <value>`")
        key, val = m.group(1), m.group(2).strip()
        flow = LABEL_FLOW.match(val)
        if flow:
            if not re.fullmatch(r'("[^"\\\\]*")(, "[^"\\\\]*")*', flow.group(1) or ""):
                fail(n, line, 'a list must read ["one", "two"], of double-quoted strings')
            out[-1][key] = re.findall(r'"([^"]*)"', flow.group(1) or "")
            continue
        scalar = LABEL_SCALAR.match(val)
        if not scalar:
            fail(n, line, 'a value must be "quoted", a plain word, or a list')
        v = scalar.group(1) if scalar.group(1) is not None else scalar.group(2)
        out[-1][key] = {"true": True, "false": False}.get(v, v)
    return out


def load_facets(warn):
    """The facet vocabulary read off labels.yml: the facets and the tag -> facet keys map.

    A label with `facet: <key>` surfaces as a facet and so does every label under it, up
    to a label that names a facet of its own; `facet_title` and `facet_blurb` say how it
    reads, once, on whichever label declares the key first. The map is from a normalised
    tag to the facet keys it reaches, built from each label's name (unless `match:
    aliases`) and its aliases, first label in the file winning a text, exactly as
    catalog.py's exact pass does.

    labels.yml is optional and so is every facet in it. With no facets the site has none
    and every output is what it was before facets existed."""
    if not LABELS.is_file():
        return [], {}
    labels = read_labels()
    by_id, order = {}, []
    for lab in labels:
        if lab["id"] in by_id:
            sys.exit("build_tools: label %s is listed twice in %s" % (lab["id"], LABELS))
        by_id[lab["id"]] = lab
    for lab in labels:
        if lab["parent"] and lab["parent"] not in by_id:
            sys.exit("build_tools: label %s has parent %s, which is not a label" % (lab["id"], lab["parent"]))

    def facet_of(lid):
        seen = set()
        while lid and lid not in seen:
            seen.add(lid)
            if by_id[lid].get("facet"):
                return by_id[lid]["facet"]
            lid = by_id[lid]["parent"]
        return None

    facets = {}
    for lab in labels:
        key = lab.get("facet")
        if not key:
            continue
        if not re.fullmatch(r"[a-z0-9-]+", str(key)):
            sys.exit("build_tools: facet key %r on label %s is not a lowercase slug" % (key, lab["id"]))
        if key not in facets:
            check_blurb("facet " + key, lab.get("facet_blurb"), warn)
            facets[key] = {"key": key, "title": lab.get("facet_title") or humanize(key),
                           "blurb": lab.get("facet_blurb", ""), "index": "/facets/%s/" % key}
            order.append(facets[key])
        elif lab.get("facet_title") or lab.get("facet_blurb"):
            sys.exit("build_tools: label %s joins facet %s, which another label already names; "
                     "drop its facet_title and facet_blurb" % (lab["id"], key))

    of_tag, claimed = {}, {}
    for lab in labels:
        texts = ([] if lab.get("match") == "aliases" else [lab.get("name", "")]) + list(lab["aliases"])
        key = facet_of(lab["id"])
        for text in texts:
            n = label_norm(text)
            if not n or n in claimed:
                continue
            claimed[n] = lab["id"]
            if key:
                of_tag.setdefault(n, []).append(key)
    return order, of_tag


def facets_of(tags, of_tag, order):
    """The facet keys a page's tags roll up to, in the vocabulary's order."""
    hit = {k for t in tags for k in of_tag.get(label_norm(t), ())}
    return [f["key"] for f in order if f["key"] in hit]


def is_redirect(file):
    """A page left behind to send old links on (as in the blog, those are not listed)."""
    return re.search(r'http-equiv=["\']refresh', file.read_text(encoding="utf-8", errors="replace")[:2000], re.I) is not None


def discover(district):
    """Tool pages of one district, unsorted: dicts with path, file, name, stem, is_dir, root_dir."""
    found = []
    for d in district["dirs"]:
        base = ROOT / d
        if not base.is_dir():
            continue
        for f in sorted(base.glob("*.html")):
            if f.name == "index.html" or is_redirect(f):
                continue
            found.append({"path": "/%s/%s" % (d, f.name), "file": f, "name": f.name,
                          "stem": f.stem, "is_dir": False, "root_dir": base, "dir": d})
        for sub in sorted(p for p in base.iterdir() if p.is_dir()):
            if (sub / "index.html").is_file():
                found.append({"path": "/%s/%s/" % (d, sub.name), "file": sub / "index.html", "name": sub.name,
                              "stem": sub.name, "is_dir": True, "root_dir": base, "dir": d})
    return found


DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_shallow = None


def is_shallow():
    global _shallow
    if _shallow is None:
        _shallow = (_git("rev-parse", "--is-shallow-repository") or "").strip() == "true"
    return _shallow


def _git(*args):
    try:
        return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    except (OSError, subprocess.CalledProcessError):
        return None


def git_added(file):
    """Author date (YYYY-MM-DD) of the commit that first added `file`, or None when git
    is missing or does not know the file.

    Renames are followed, copies are not: `git log --follow` also walks through a
    copy (a new tool started from an old one, or a page moved out of an index.html),
    which would date the new tool by its template. So the trace stops at the first
    copy, and the earliest plain add of the path itself also counts (a page that was
    deleted and added again keeps its first date)."""
    rel = file.relative_to(ROOT).as_posix()
    dates = []
    out = _git("log", "--follow", "--name-status", "--format=%x00%as", "--", rel)
    if out is None:
        return None
    for rec in out.split("\0")[1:]:
        lines = [l for l in rec.splitlines() if l.strip()]
        if not lines or not DATE_RE.match(lines[0]):
            continue
        dates.append(lines[0])
        if any(l.startswith("C") for l in lines[1:]):
            break
    trace = dates[-1] if dates else None
    plain = (_git("log", "--diff-filter=A", "--format=%as", "--", rel) or "").split()
    cands = [d for d in (trace, plain[-1] if plain else None) if d and DATE_RE.match(d)]
    return min(cands) if cands else None


def tool_added(path, file, note, warn):
    """The page's "added" date: the notes, else git (with a warning), else None (with a warning)."""
    added = (note or {}).get("added")
    if added is not None:
        if isinstance(added, str) and DATE_RE.match(added):
            return added
        warn("added date for %s is not YYYY-MM-DD: %r; ignored" % (path, added))
    got = git_added(file)
    if got:
        warn("no added date for %s; using git date %s%s (add it to tool-notes.json, or run --stamp-dates)" % (
            path, got, " from a shallow clone" if is_shallow() else ""))
        return got
    warn("no added date for %s and git has none; sorted as newest" % path)
    return None


BLURB_MAX = 92
BLURB_FILLER = re.compile(r"^(various|assorted|miscellaneous|a collection|a set of|some)\b", re.I)


def check_blurb(label, text, warn):
    """House rule for blurbs (see _readme in tool-notes.json): one line, no final period,
    no filler opening, at most BLURB_MAX characters."""
    if not text:
        return
    if text.rstrip().endswith("."):
        warn("blurb for %s ends with a period" % label)
    if len(text) > BLURB_MAX:
        warn("blurb for %s is %d characters (max %d)" % (label, len(text), BLURB_MAX))
    if BLURB_FILLER.match(text):
        warn("blurb for %s opens with a filler word" % label)


def external_tools(district, warn):
    """Entries of a district's "external" list: pages hosted outside this repo."""
    out = []
    base = district.get("sourceBase", "")
    synced = []
    if district.get("externalFile"):
        f = ROOT / district["externalFile"]
        if f.is_file():
            synced = json.loads(f.read_text(encoding="utf-8")).get("pages", [])
        else:
            warn("district %s: %s missing (python3 scripts/sync_experiments.py)" % (district["key"], district["externalFile"]))
    for x in district.get("external", []) + synced:
        if x not in synced:  # synced blurbs are written for the experiments page, not to this site's 92-character rule
            check_blurb(x["href"], x.get("blurb"), warn)
        src = x.get("source")
        out.append({
            "slug": src or re.sub(r"[^a-z0-9]+", "-", x["title"].lower()).strip("-"),
            "title": x["title"], "blurb": x.get("blurb", ""), "path": x["href"],
            "kind": x.get("kind") or "tool", "featured": bool(x.get("featured")), "district": district["key"],
            "readme": (base + src + "/") if (src and base) else None,
            "added": x.get("added"), "image": local_image(x.get("image")),
            "tags": clean_tags(x.get("tags", [])),
        })
        if not x.get("added"):
            warn("no added date for external %s" % x["href"])
    return out


def build_model(notes, facets, of_tag, warn):
    districts = sorted(notes["districts"], key=lambda d: (d.get("order", 999), d["key"]))
    known = notes.get("tools", {})
    seen = set()
    unfaceted = []
    model = []
    for d in districts:
        tools = []
        for e in discover(d):
            seen.add(e["path"])
            note = known.get(e["path"])
            page_title, page_desc, image, page_tags = read_page_meta(e["file"])
            readme = readme_for(e["root_dir"], e)
            added = tool_added(e["path"], e["file"], note, warn)
            if note is not None and "title" not in note and "blurb" not in note:
                note = None  # a note that only carries a date is not a curated one
            if note is None:
                warn("no curated note for %s" % e["path"])
                title = page_title or humanize(e["stem"])
                blurb = trim_blurb(page_desc) if page_desc else trim_blurb(readme_paragraph(readme))
                featured, kind = False, "tool"
            else:
                title = note.get("title") or page_title or humanize(e["stem"])
                blurb = note.get("blurb")
                if blurb is None:
                    blurb = trim_blurb(page_desc) if page_desc else trim_blurb(readme_paragraph(readme))
                featured = bool(note.get("featured"))
                kind = note.get("kind") or "tool"
            if note is not None:
                check_blurb(e["path"], blurb, warn)
            tools.append({
                "slug": e["stem"], "title": title, "blurb": blurb, "path": e["path"],
                "kind": kind, "featured": featured, "district": d["key"], "added": added, "image": image,
                "readme": ("/%s/%s" % (e["dir"], readme.relative_to(e["root_dir"]).as_posix())) if readme else None,
                "tags": page_tags,
            })
        tools += external_tools(d, warn)
        if facets:
            for t in tools:
                t["facets"] = facets_of(t["tags"], of_tag, facets)
                if not t["tags"]:
                    warn("no tags for %s; add <meta name=\"tags\" content=\"...\"> to the page" % t["path"]
                         if not t["path"].startswith("http") else
                         "no tags for external %s; add \"tags\" to its entry" % t["path"])
                elif not t["facets"]:
                    # a page can belong to no facet; that is a note, not something to fix
                    unfaceted.append(t["path"])
        # newest first (an undated page is one git has not seen yet, so the newest), then A-Z
        tools.sort(key=lambda t: (sort_key(t["title"]), t["path"]))
        tools.sort(key=lambda t: t.get("added") or "9999-99-99", reverse=True)
        check_blurb("district " + d["key"], d["blurb"], warn)
        model.append({
            "slug": d["key"], "title": d["title"], "blurb": d["blurb"], "path": d["index"],
            "places": int(d.get("cardPlaces", DEFAULT_PLACES)), "tools": tools,
            "offSheet": bool(d.get("offSheet")),
        })
    for p in sorted(known):
        if p not in seen:
            warn("note for %s has no file; skipped" % p)
    if unfaceted:
        print("note: %d page(s) in no facet: %s" % (len(unfaceted), ", ".join(sorted(unfaceted))), file=sys.stderr)
    return model


# ── markup ─────────────────────────────────────────────────────────

def place_li(t, indent="", extra=""):
    sub = '<span class="sub">%s</span>' % esc(t["blurb"]) if t["blurb"] else ""
    if t.get("added"):
        extra += ' data-added="%s"' % esc_attr(t["added"])
    img = ('<img class="thumb" src="%s" alt="" width="1200" height="630" loading="lazy" decoding="async">' % esc_attr(t["image"])
           if t.get("image") else "")
    return '%s<li%s><a href="%s">%s<span class="nm">%s</span>%s</a></li>' % (
        indent, extra, esc_attr(href(t["path"])), img, esc(t["title"]), sub)


def home_cards(model, noun="tools", indent=6):
    out = []
    pad = " " * indent
    for d in model:
        n = len(d["tools"])
        places = ("\n" + " " * (indent + 4)).join(
            '<li><a href="%s">%s</a></li>' % (esc_attr(href(t["path"])), esc(t["title"]))
            for t in d["tools"][: d["places"]])
        more = "All %d %s" % (n, noun)
        out.append(
            '{pad}<li class="district" data-slug="{slug}">\n'
            '{pad}  <div class="district__head"><h3><a href="{href}">{title}</a></h3><p class="spot"><b>{n}</b> {noun}</p></div>\n'
            '{pad}  <p class="blurb">{blurb}</p>\n'
            '{pad}  <ul class="places">\n'
            '{pad}    {places}\n'
            '{pad}  </ul>\n'
            '{pad}  <a class="more arr" href="{href}">{more}</a>\n'
            '{pad}</li>'.format(pad=pad, slug=esc_attr(d["slug"]), title=esc(d["title"]), n=n, noun=noun,
                                 blurb=esc(d["blurb"]), places=places, href=esc_attr(href(d["path"])), more=more))
    return "\n" + "\n".join(out) + "\n"


def facet_model(model, facets):
    """One entry per facet that has at least one page, shaped like a district entry so the
    same markup builds its cards and its list. Biggest facet first, then A-Z: the order
    is a fact about the pages, so no one has to keep a list in step with them."""
    out = []
    for f in facets:
        tools = [t for d in model for t in d["tools"] if f["key"] in t.get("facets", ())]
        if not tools:
            continue
        tools.sort(key=lambda t: (sort_key(t["title"]), t["path"]))
        tools.sort(key=lambda t: t.get("added") or "9999-99-99", reverse=True)
        out.append({"slug": f["key"], "title": f["title"], "blurb": f["blurb"], "path": f["index"],
                    "places": DEFAULT_PLACES, "tools": tools})
    out.sort(key=lambda f: (-len(f["tools"]), sort_key(f["title"])))
    return out


# ── facet pages ────────────────────────────────────────────────────
# These have no hand-written shell: the script writes the whole file, as
# scripts/build_blog.py writes blog/index.html. The chrome matches a district page
# (data-sheet="band", so weather.js and the Kartverket credit belong here too).

FACET_FOOT = """<footer class="site-foot">
  <svg class="oscar" viewBox="0 0 64 40" role="img" aria-label="Scram!"><svg x="0" y="0" width="64" height="64" viewBox="0 0 16 16"><use href="#oscar"/></svg></svg>
  <div class="in">
    <div class="foot-row">
      <p><a href="/">austegard.com</a> &middot; <a href="/tools.html">Tools</a> &middot; <a href="/blog/">Blog</a> &middot; <a href="/feed.xml">Feed</a></p>
      <p class="attrib">Kartdata &copy; Kartverket (CC BY 4.0)</p>
    </div>
  </div>
  <svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><symbol id="oscar" viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="var(--fur)" d="M4 0h8v1H4zM2 1h12v1H2zM1 2h14v1H1zM0 3h16v6H0zM1 9h14v5H1zM2 14h12v1H2zM4 15h8v1H4z"/><path fill="var(--fur-d)" d="M9 2h1v1H9zM0 5h1v1H0zM15 6h1v1h-1zM2 8h1v1H2zM5 8h6v1H5zM13 8h1v1h-1zM5 14h1v1H5zM10 14h1v1h-1zM12 14h1v1h-1z"/><path fill="var(--fur-l)" d="M4 1h1v1H4zM10 1h1v1h-1zM2 2h1v1H2zM12 2h1v1h-1zM14 13h1v1h-1zM3 14h1v1H3z"/><path fill="var(--brow)" d="M3 3h2v1H3zM11 3h2v1h-2zM4 4h3v1H4zM9 4h3v1H9z"/><path fill="var(--eye)" d="M3 5h4v1H3zM9 5h4v1H9zM3 6h1v2H3zM6 6h1v2H6zM9 6h1v2H9zM12 6h1v2h-1z"/><path fill="var(--dark)" d="M4 6h2v2H4zM10 6h2v2h-2zM2 9h12v1H2zM2 10h3v1H2zM11 10h3v1h-3zM2 11h2v2H2zM12 11h2v2h-2zM3 13h2v1H3zM11 13h2v1h-2zM6 14h4v1H6z"/><path fill="var(--o-tongue)" d="M5 10h6v1H5zM4 11h8v2H4zM5 13h6v1H5z"/></symbol></svg>
</footer>"""

FACET_PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="ai-disclosure" content="ai-assisted">
<title>{title} | Oskar Austegard</title>
<meta name="description" content="{description}">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#f0f1eb" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#12140f" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="apple-touch-icon" href="/images/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="preload" href="/fonts/fraunces-roman.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/dm-sans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/styles/style.css">
<script src="/scripts/weather.js" defer></script>
</head>
<body data-sheet="band" style="--band-h:200px">
<a class="skip" href="#main">Skip to the content</a>
<header class="sheet-bar">
  <div class="in">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/"><b lang="nb">Kartblad</b> Flat&oslash;y</a><span class="sep" aria-hidden="true">/</span><a href="/tools.html">Tools</a>{crumb}<span class="sep" aria-hidden="true">/</span><span aria-current="page">{title}</span></nav>
    <p class="coords">60.537&deg; N 5.269&deg; E</p>
  </div>
</header>

<main id="main">
  <div class="in sec-end">
    <header class="page-head">
      <p class="kicker"><b lang="nb">{kicker_nb}</b> &middot; {kicker}</p>
      <h1>{title}</h1>
      <p class="lede">{lede}</p>
    </header>
{body}
  </div>
</main>
{foot}
</body>
</html>
"""


def facet_spread(f, model):
    """One line under a facet's heading: how many pages it holds and which grid squares
    they sit in, so the page says plainly that a facet cuts across them."""
    order = [d["slug"] for d in model]
    titles = {d["slug"]: d["title"] for d in model}
    off = {d["slug"] for d in model if d.get("offSheet")}
    seen = [k for k in order if any(t["district"] == k for t in f["tools"])]
    link = lambda k: '<a href="%s">%s</a>' % (
        esc_attr(href(next(d["path"] for d in model if d["slug"] == k))), esc(titles[k]))
    sq = [k for k in seen if k not in off]
    sh = [k for k in seen if k in off]
    n = len(f["tools"])
    where = []
    if sq:
        where.append("in %d %s: %s" % (len(sq), "grid square" if len(sq) == 1 else "grid squares",
                                       ", ".join(link(k) for k in sq)))
    if sh:
        where.append("on the %s %s" % (", ".join(link(k) for k in sh),
                                       "sheet" if len(sh) == 1 else "sheets"))
    return '<p class="measure">%d %s %s</p>' % (
        n, "page" if n == 1 else "pages", ", and ".join(where))


def facet_wider(f):
    """A facet is the strict read of labels.yml: a page reaches it only when one of its own
    tags matches a label's name or alias. The search reads the whole text, so it finds pages
    whose tags never said so. Say that, and link it.

    The link is a query, not /search/?label=. That filter takes one label and covers its
    subtree, but a facet is carried by up to nine labels: for `documents` one label reaches 9
    of its 23 pages, and the only label whose subtree covers `maps` is `biking`. A query
    ranks, so its head is on topic and its tail is loose, which is the honest shape here."""
    return ('<p class="measure">Listed from each page\'s own tags. '
            '<a href="/search/?q=%s&amp;kind=tool">The search looks wider</a>: '
            'it reads the whole text, so it also finds pages whose tags never said so.</p>'
            % quote(f["title"], safe=""))


def facet_page(f, model):
    body = ["    " + facet_spread(f, model), "    " + facet_wider(f),
            district_tools_region(f).lstrip("\n").rstrip()]
    return FACET_PAGE.format(
        title=esc(f["title"]), description=esc_attr(f["blurb"]),
        crumb='<span class="sep" aria-hidden="true">/</span><a href="/facets/">Facets</a>',
        kicker_nb="Lei", kicker="Facet", lede=esc(f["blurb"]),
        body="\n".join(body), foot=FACET_FOOT)


def facets_index_page(fmodel, total):
    n = len(fmodel)
    lede = ("What the %d pages are about, across the grid squares they live in: a page has one "
            "grid square and any number of facets" % total)
    body = ['    <ul class="districts">' + home_cards(fmodel, "pages", 6).rstrip("\n") + "\n    </ul>"]
    return FACET_PAGE.format(
        title="Facets", description=esc_attr("Cross-cutting subjects on austegard.com: %d facets over %d pages." % (n, total)),
        crumb="", kicker_nb="Leier", kicker="Facets", lede=esc(lede),
        body="\n".join(body), foot=FACET_FOOT)




def blog_entries():
    """Real posts (dated, not redirect stubs), newest first: title, description, href."""
    out = []
    for f in sorted((ROOT / "blog").glob("*.html")):
        if f.name in ("index.html", "_template.html"):
            continue
        s = f.read_text(encoding="utf-8", errors="replace")
        if re.search(r'http-equiv=["\']refresh', s, re.I):
            continue
        m = re.search(r'<meta name="article:published_time" content="([^"]+)"', s)
        if not m:
            continue
        ti = re.search(r'<meta property="og:title" content="([^"]*)"', s) or re.search(r"<title>(.*?)</title>", s, re.S)
        de = re.search(r'<meta name="description" content="([^"]*)"', s)
        title = unescape(ti.group(1)).strip() if ti else f.stem
        out.append((m.group(1), {"title": title, "blurb": unescape(de.group(1)).strip() if de else "",
                                 "path": "/blog/" + f.name}))
    return [e for _, e in sorted(out, key=lambda x: x[0], reverse=True)]


def extra_sections(notes):
    """Search-only groups: not counted as tools, hidden until a query matches them."""
    groups = [("elsewhere", "Elsewhere", [{"title": e["title"], "blurb": e["blurb"], "path": e["href"]}
                                         for e in notes.get("elsewhere", [])]),
              ("blog", "Blog posts", blog_entries())]
    lines = []
    for slug, title, items in groups:
        if not items:
            continue
        lines.append('<section class="hub-d hub-x" id="x-%s" data-slug="%s" aria-labelledby="h-x-%s" hidden>' % (slug, slug, slug))
        lines.append('  <div class="hub-d__head"><h2 id="h-x-%s">%s</h2><p class="spot"><b>%d</b> <span>matches</span></p></div>' % (slug, esc(title), len(items)))
        lines.append('  <ul class="place-list">')
        for t in items:
            ext = t["path"].startswith("http")
            lines.append(place_li(t, "    ", ' data-kind="%s"' % ("link" if ext else "post")).replace(
                'href="%s"' % esc_attr(href(t["path"])), 'href="%s"' % esc_attr(t["path"] if ext else href(t["path"]))))
        lines.append("  </ul>")
        lines.append("</section>")
    return lines


SORT_SCRIPT = '<script src="/scripts/sort-list.js" defer></script>'


def sort_control(list_ids, label):
    """Order buttons for one or more place-lists. Hidden until /scripts/sort-list.js runs:
    without JS the generated order (newest first) stands."""
    ids = esc_attr(" ".join(list_ids))
    btn = '<button type="button" data-sort="%s" aria-controls="%s" aria-pressed="%s">%s</button>'
    return ('<div class="sort-ctl" role="group" aria-label="%s" hidden><span class="kicker">Order</span>'
            % esc_attr(label)
            + btn % ("new", ids, "true", "Newest")
            + btn % ("az", ids, "false", "A&ndash;Z")
            + "</div>")


def sheets_region(sheets, indent=8):
    """A Signposts entry per neighbouring sheet: a site of its own, not a square here."""
    ind = " " * indent
    out = []
    for d in sheets:
        n = len(d["tools"])
        out.append('%s<li><a href="%s"><span class="nm">%s</span><span class="sub">%d %s, its own sheet</span></a></li>'
                   % (ind, esc_attr(href(d["path"])), esc(d["title"]), n, "page" if n == 1 else "pages"))
    return "\n" + "\n".join(out) + "\n" + " " * (indent - 2)


def hub_region(model, notes=None, fmodel=()):
    ind = "    "
    squares = [d for d in model if not d.get("offSheet")]
    sheets = [d for d in model if d.get("offSheet")]
    item = lambda d: '  <li><a href="#%s">%s <i>%d</i></a></li>' % (
        esc_attr(d["slug"]), esc(d["title"]), len(d["tools"]))
    lines = ['<nav class="jump" aria-label="Grid squares"><span class="kicker"><b lang="nb">Ruter</b> &middot; Grid squares</span><ul>']
    lines += [item(d) for d in squares]
    lines.append("</ul></nav>")
    if sheets:
        # its pages are still listed below: /tools.html is the whole catalogue
        lines.append('<nav class="jump" aria-label="Neighbouring sheets"><span class="kicker"><b lang="nb">Nabokartblad</b> &middot; Neighbouring sheet%s</span><ul>'
                     % ("" if len(sheets) == 1 else "s"))
        lines += [item(d) for d in sheets]
        lines.append("</ul></nav>")
    if fmodel:
        lines.append('<nav class="jump" aria-label="Facets"><span class="kicker"><b lang="nb">Leier</b> &middot; <a href="/facets/">Facets</a></span><ul>')
        for f in fmodel:
            lines.append('  <li><a href="%s">%s <i>%d</i></a></li>' % (esc_attr(href(f["path"])), esc(f["title"]), len(f["tools"])))
        lines.append("</ul></nav>")
    lines.append(sort_control(["list-" + d["slug"] for d in model], "Order of the tools in each grid square"))
    lines.append('<div id="hub">')
    inner = []
    for d in model:
        n = len(d["tools"])
        inner.append('<section class="hub-d" id="%s" data-slug="%s" aria-labelledby="h-%s">' % (
            esc_attr(d["slug"]), esc_attr(d["slug"]), esc_attr(d["slug"])))
        inner.append('  <div class="hub-d__head"><h2 id="h-%s"><a href="%s">%s</a></h2><p class="spot"><b>%d</b> <span>tools</span></p></div>' % (
            esc_attr(d["slug"]), esc_attr(href(d["path"])), esc(d["title"]), n))
        inner.append('  <p class="blurb">%s</p>' % esc(d["blurb"]))
        inner.append('  <ul class="place-list" id="list-%s">' % esc_attr(d["slug"]))
        for t in d["tools"]:
            inner.append(place_li(t, "    ", ' data-kind="%s"' % esc_attr(t["kind"])))
        inner.append("  </ul>")
        inner.append("</section>")
    inner += extra_sections(notes or {})
    lines += ["  " + l for l in inner]
    lines.append("</div>")
    lines.append(SORT_SCRIPT)
    return "\n" + "\n".join(ind + l for l in lines) + "\n"


def district_tools_region(d):
    ind = "    "
    lines = [sort_control(["tools-list"], "Order of the tools"), '<ul class="place-list" id="tools-list">']
    lines += [place_li(t, "  ") for t in d["tools"]]
    lines.append("</ul>")
    lines.append(SORT_SCRIPT)
    return "\n" + "\n".join(ind + l for l in lines) + "\n" + ind


def district_readmes_region(d):
    ind = "    "
    items = [t for t in d["tools"] if t["readme"]]
    if not items:
        return "\n" + ind
    if all(t["readme"].startswith("https://") for t in items):  # external entries: one source directory each
        lines = ['<h2 id="h-readmes">Writeups</h2>',
                 '<p class="measure">Each experiment&rsquo;s directory on GitHub, with its writeup, code and data.</p>']
    else:
        lines = ['<h2 id="h-readmes">Readmes</h2>',
                 '<p class="measure">README files on GitHub, for the tools that have one.</p>']
    lines.append('<ul class="t-list t-cols">')
    seen = set()
    for t in items:
        url = t["readme"] if t["readme"].startswith("https://") else REPO_BLOB + href(t["readme"].lstrip("/"))
        if url in seen:
            continue
        seen.add(url)
        lines.append('  <li><a class="ext" rel="noopener" href="%s">%s</a></li>' % (esc_attr(url), esc(t["title"])))
    lines.append("</ul>")
    return "\n" + "\n".join(ind + l for l in lines) + "\n" + ind


def tools_json(model, fmodel=()):
    """The compact list the search and the facet pages read. "tags" and "facets" are left
    out of a tool that has none, and the "facets" list out of a site that has none, so a
    build with no facets writes exactly the file it wrote before they existed."""
    total = sum(len(d["tools"]) for d in model)
    dumps = lambda o: json.dumps(o, ensure_ascii=False, separators=(",", ":"))
    ds = []
    for d in model:
        row = {"slug": d["slug"], "title": d["title"], "blurb": d["blurb"],
               "path": d["path"], "count": len(d["tools"])}
        if d.get("offSheet"):
            row["offSheet"] = True
        ds.append(row)
    fs = [{"slug": f["slug"], "title": f["title"], "blurb": f["blurb"], "path": f["path"], "count": len(f["tools"])}
          for f in fmodel]
    ts = []
    for d in model:
        for t in d["tools"]:
            row = {"slug": t["slug"], "title": t["title"], "blurb": t["blurb"], "path": t["path"],
                   "kind": t["kind"], "district": t["district"], "added": t["added"], "image": t.get("image") or None}
            if t.get("tags"):
                row["tags"] = t["tags"]
            if t.get("facets"):
                row["facets"] = t["facets"]
            ts.append(row)
    out = ['{"total":%d,' % total, '"districts":[']
    out.append(",\n".join(dumps(x) for x in ds))
    if fs:
        out.append('],\n"facets":[')
        out.append(",\n".join(dumps(x) for x in fs))
    out.append('],\n"tools":[')
    out.append(",\n".join(dumps(x) for x in ts))
    out.append("]}\n")
    return "\n".join(out)


# ── regions ────────────────────────────────────────────────────────

def replace_region(text, name, content, required, label):
    """Replace the text between <!--gen:NAME--> and <!--/gen:NAME--> (every pair).

    `content` is used as given for inline regions; a block region is one whose
    content starts with a newline, and its closing marker keeps the indent it
    already has.
    """
    pat = re.compile(r"(<!--gen:%s-->)(.*?)(<!--/gen:%s-->)" % (re.escape(name), re.escape(name)), re.S)
    if not pat.search(text):
        if required:
            sys.exit("build_tools: marker <!--gen:%s--> ... <!--/gen:%s--> missing in %s" % (name, name, label))
        return text

    def sub(m):
        body = content
        if content.startswith("\n"):
            # keep the closing marker's own indent
            before = text[: m.start(3)]
            line_start = before.rfind("\n") + 1
            lead = before[line_start:]
            close_indent = lead if lead.strip() == "" else ""
            body = content.rstrip(" ")
            body = body.rstrip("\n") + "\n" + close_indent
        return m.group(1) + body + m.group(3)

    return pat.sub(sub, text)


def stamp_dates():
    """Write the git first-commit date of every discovered page that has no "added" date
    into data/tool-notes.json. Needs full history; refuses in a shallow clone."""
    if is_shallow():
        sys.exit("build_tools: shallow clone; run git fetch --unshallow first")
    notes = load_notes()
    tools = notes.setdefault("tools", {})
    n = 0
    for d in notes["districts"]:
        for e in discover(d):
            note = tools.get(e["path"])
            if note is not None and note.get("added"):
                continue
            got = git_added(e["file"])
            if not got:
                print("warning: git has no date for %s" % e["path"], file=sys.stderr)
                continue
            if note is None:
                tools[e["path"]] = {"added": got}
            else:
                note["added"] = got
            n += 1
            print("%s  %s" % (got, e["path"]))
    NOTES.write_text(json.dumps(notes, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("stamped %d date(s) in %s" % (n, NOTES.relative_to(ROOT).as_posix()))
    return 0


def tags_report(model):
    """Every tag that no label in labels.yml claims, most used first.

    Not a warning: a tag can be too specific to deserve a label, and it is still a search
    tag. This is the list to read when a page has landed in no facet, or in the wrong one,
    because the fix is nearly always an alias on the label that should have caught it."""
    claimed = set()
    for lab in read_labels():
        texts = ([] if lab.get("match") == "aliases" else [lab.get("name", "")]) + list(lab["aliases"])
        claimed.update(n for n in (label_norm(t) for t in texts) if n)
    use = {}
    for d in model:
        for t in d["tools"]:
            for tag in t["tags"]:
                if label_norm(tag) not in claimed:
                    use[tag] = use.get(tag, 0) + 1
    print("%d tag(s) in %d use(s) match no label in %s" % (
        len(use), sum(use.values()), LABELS.relative_to(ROOT).as_posix()))
    for tag, n in sorted(use.items(), key=lambda kv: (-kv[1], kv[0])):
        print("  %3d  %s" % (n, tag))
    return 0


def main(argv):
    check = "--check" in argv
    dry = "--dry-run" in argv
    unknown = [a for a in argv if a not in ("--check", "--dry-run", "--stamp-dates", "--tags")]
    if unknown:
        sys.exit("usage: build_tools.py [--check | --dry-run | --stamp-dates | --tags]  (unknown: %s)"
                 % " ".join(unknown))
    if "--stamp-dates" in argv:
        return stamp_dates()

    warnings = []

    def warn(msg):
        warnings.append(msg)
        print("warning: " + msg, file=sys.stderr)

    notes = load_notes()
    facets, of_tag = load_facets(warn)
    model = build_model(notes, facets, of_tag, warn)
    if "--tags" in argv:
        return tags_report(model)
    fmodel = facet_model(model, facets)
    for f in facets:
        if not any(x["slug"] == f["key"] for x in fmodel):
            warn("facet %s has no page; a label in %s names it but no page's tags reach it"
                 % (f["key"], LABELS.relative_to(ROOT).as_posix()))
    total = sum(len(d["tools"]) for d in model)
    outputs = {}  # Path -> new text

    outputs[OUT_JSON] = tools_json(model, fmodel)

    def edit(path, fn):
        if not path.is_file():
            sys.exit("build_tools: missing %s" % path)
        text = path.read_text(encoding="utf-8")
        outputs[path] = fn(text, path.relative_to(ROOT).as_posix())

    squares = [d for d in model if not d["offSheet"]]
    sheets = [d for d in model if d["offSheet"]]

    def home(text, label):
        text = replace_region(text, "districts", home_cards(squares), True, label)
        text = replace_region(text, "sheets", sheets_region(sheets), True, label)
        return replace_region(text, "total", str(total), True, label)

    edit(ROOT / "index.html", home)

    def hub(text, label):
        text = replace_region(text, "hub", hub_region(model, notes, fmodel), True, label)
        return replace_region(text, "total", str(total), True, label)

    edit(ROOT / "tools.html", hub)

    for f in fmodel:
        outputs[FACET_DIR / f["slug"] / "index.html"] = facet_page(f, model)
    if fmodel:
        outputs[FACET_DIR / "index.html"] = facets_index_page(fmodel, total)

    elsewhere = {d["key"] for d in notes["districts"] if d.get("pageElsewhere")}
    for d in model:
        if d["slug"] in elsewhere:
            continue
        def page(text, label, d=d):
            text = replace_region(text, "blurb", esc(d["blurb"]), True, label)
            text = replace_region(text, "tools", district_tools_region(d), True, label)
            return replace_region(text, "readmes", district_readmes_region(d), False, label)
        edit(ROOT / d["path"].strip("/") / "index.html", page)

    stale = []
    for path, new in outputs.items():
        old = path.read_text(encoding="utf-8") if path.is_file() else None
        if old != new:
            stale.append(path)
    # a facet page whose facet is gone (renamed, or its last page lost the tag)
    gone = sorted(p for p in FACET_DIR.glob("**/index.html") if p not in outputs) if FACET_DIR.is_dir() else []

    rels = [p.relative_to(ROOT).as_posix() for p in stale + gone]
    if check:
        if stale or gone:
            print("stale (run python3 scripts/build_tools.py):", file=sys.stderr)
            for r in rels:
                print("  " + r, file=sys.stderr)
            return 1
        print("up to date: %d tools in %d districts, %d facets" % (total, len(model), len(fmodel)))
        return 0
    if dry:
        for r in rels:
            print("would change " + r)
        print("%d tools in %d districts, %d facets, %d file(s) would change, %d warning(s)" % (
            total, len(model), len(fmodel), len(rels), len(warnings)))
        return 0
    for path in stale:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(outputs[path], encoding="utf-8")
        print("wrote " + path.relative_to(ROOT).as_posix())
    for path in gone:
        path.unlink()
        if not any(path.parent.iterdir()):
            path.parent.rmdir()
        print("removed " + path.relative_to(ROOT).as_posix())
    print("%d tools in %d districts, %d facets, %d file(s) written, %d warning(s)" % (
        total, len(model), len(fmodel), len(stale) + len(gone), len(warnings)))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
