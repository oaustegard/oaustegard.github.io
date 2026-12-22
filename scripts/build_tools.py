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
  blurb, optional featured, kind, source, image), or name a JSON file of them in
  "externalFile" ({"pages": [...]}, same fields). The Experiments district reads
  data/experiments.json, which scripts/sync_experiments.py copies from
  experiments.austegard.com/pages.json; its page is that generated index in the
  oaustegard/experiments repo, so "pageElsewhere": true tells this script not to
  write a district page. No network access at build time.

Dates: "added" in the notes is the date of the page's first commit (renames
followed, copies not; see git_added). A page without one gets its git date, with a warning; in a shallow
checkout (CI) that is the oldest commit fetched, which for a page committed in
the push being built is the right day. A page git does not know gets no date
and sorts as the newest. --stamp-dates writes the git dates of every page that
has none into data/tool-notes.json; run it in a full clone (git fetch --unshallow).

Writes:
  data/tools.json       compact list for search: districts and tools
  index.html            <!--gen:districts--> (district cards), <!--gen:total-->
  tools.html            <!--gen:hub--> (jump list and districts), <!--gen:total-->
  <district>/index.html <!--gen:blurb-->, <!--gen:tools--> (place-list rows),
                        <!--gen:readmes--> (links to the READMEs on GitHub)
Only the text between a marker pair changes.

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
    """<title>, meta description and og:image of a page."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title = ""
        self.description = ""
        self.image = ""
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

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False

    def handle_data(self, data):
        if self._in_title and not self._done:
            self.title += data


def read_page_meta(file):
    p = HeadMeta()
    try:
        p.feed(file.read_text(encoding="utf-8", errors="replace"))
    except Exception:
        pass
    title = re.sub(r"\s+", " ", p.title).strip()
    if title.endswith(SITE_SUFFIX):
        title = title[: -len(SITE_SUFFIX)].strip()
    return title, re.sub(r"\s+", " ", p.description).strip(), local_image(p.image)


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
        })
        if not x.get("added"):
            warn("no added date for external %s" % x["href"])
    return out


def build_model(notes, warn):
    districts = sorted(notes["districts"], key=lambda d: (d.get("order", 999), d["key"]))
    known = notes.get("tools", {})
    seen = set()
    model = []
    for d in districts:
        tools = []
        for e in discover(d):
            seen.add(e["path"])
            note = known.get(e["path"])
            page_title, page_desc, image = read_page_meta(e["file"])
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
            })
        tools += external_tools(d, warn)
        # newest first (an undated page is one git has not seen yet, so the newest), then A-Z
        tools.sort(key=lambda t: (sort_key(t["title"]), t["path"]))
        tools.sort(key=lambda t: t.get("added") or "9999-99-99", reverse=True)
        check_blurb("district " + d["key"], d["blurb"], warn)
        model.append({
            "slug": d["key"], "title": d["title"], "blurb": d["blurb"], "path": d["index"],
            "places": int(d.get("cardPlaces", DEFAULT_PLACES)), "tools": tools,
        })
    for p in sorted(known):
        if p not in seen:
            warn("note for %s has no file; skipped" % p)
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


def home_cards(model):
    out = []
    for d in model:
        n = len(d["tools"])
        places = ("\n" + " " * 10).join(
            '<li><a href="%s">%s</a></li>' % (esc_attr(href(t["path"])), esc(t["title"]))
            for t in d["tools"][: d["places"]])
        more = "All %d tools" % n
        out.append(
            '      <li class="district" data-slug="{slug}">\n'
            '        <div class="district__head"><h3><a href="{href}">{title}</a></h3><p class="spot"><b>{n}</b> tools</p></div>\n'
            '        <p class="blurb">{blurb}</p>\n'
            '        <ul class="places">\n'
            '          {places}\n'
            '        </ul>\n'
            '        <a class="more arr" href="{href}">{more}</a>\n'
            '      </li>'.format(slug=esc_attr(d["slug"]), title=esc(d["title"]), n=n, blurb=esc(d["blurb"]),
                                 places=places, href=esc_attr(href(d["path"])), more=more))
    return "\n" + "\n".join(out) + "\n"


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


def hub_region(model, notes=None):
    ind = "    "
    lines = ['<nav class="jump" aria-label="Districts"><span class="kicker"><b lang="nb">Distrikter</b> &middot; Districts</span><ul>']
    for d in model:
        lines.append('  <li><a href="#%s">%s <i>%d</i></a></li>' % (esc_attr(d["slug"]), esc(d["title"]), len(d["tools"])))
    lines.append("</ul></nav>")
    lines.append(sort_control(["list-" + d["slug"] for d in model], "Order of the tools in each district"))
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


def tools_json(model):
    total = sum(len(d["tools"]) for d in model)
    dumps = lambda o: json.dumps(o, ensure_ascii=False, separators=(",", ":"))
    ds = [{"slug": d["slug"], "title": d["title"], "blurb": d["blurb"], "path": d["path"], "count": len(d["tools"])}
          for d in model]
    ts = [{"slug": t["slug"], "title": t["title"], "blurb": t["blurb"], "path": t["path"],
           "kind": t["kind"], "district": t["district"], "added": t["added"], "image": t.get("image") or None}
          for d in model for t in d["tools"]]
    out = ['{"total":%d,' % total, '"districts":[']
    out.append(",\n".join(dumps(x) for x in ds))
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


def main(argv):
    check = "--check" in argv
    dry = "--dry-run" in argv
    unknown = [a for a in argv if a not in ("--check", "--dry-run", "--stamp-dates")]
    if unknown:
        sys.exit("usage: build_tools.py [--check | --dry-run | --stamp-dates]  (unknown: %s)" % " ".join(unknown))
    if "--stamp-dates" in argv:
        return stamp_dates()

    warnings = []

    def warn(msg):
        warnings.append(msg)
        print("warning: " + msg, file=sys.stderr)

    notes = load_notes()
    model = build_model(notes, warn)
    total = sum(len(d["tools"]) for d in model)
    outputs = {}  # Path -> new text

    outputs[OUT_JSON] = tools_json(model)

    def edit(path, fn):
        if not path.is_file():
            sys.exit("build_tools: missing %s" % path)
        text = path.read_text(encoding="utf-8")
        outputs[path] = fn(text, path.relative_to(ROOT).as_posix())

    def home(text, label):
        text = replace_region(text, "districts", home_cards(model), True, label)
        return replace_region(text, "total", str(total), True, label)

    edit(ROOT / "index.html", home)

    def hub(text, label):
        text = replace_region(text, "hub", hub_region(model, notes), True, label)
        return replace_region(text, "total", str(total), True, label)

    edit(ROOT / "tools.html", hub)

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

    rels = [p.relative_to(ROOT).as_posix() for p in stale]
    if check:
        if stale:
            print("stale (run python3 scripts/build_tools.py):", file=sys.stderr)
            for r in rels:
                print("  " + r, file=sys.stderr)
            return 1
        print("up to date: %d tools in %d districts" % (total, len(model)))
        return 0
    if dry:
        for r in rels:
            print("would change " + r)
        print("%d tools in %d districts, %d file(s) would change, %d warning(s)" % (total, len(model), len(rels), len(warnings)))
        return 0
    for path in stale:
        path.write_text(outputs[path], encoding="utf-8")
        print("wrote " + path.relative_to(ROOT).as_posix())
    print("%d tools in %d districts, %d file(s) written, %d warning(s)" % (total, len(model), len(stale), len(warnings)))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
