#!/usr/bin/env python3
"""
sitemap.py: write sitemap.xml for the deploy.

  python3 scripts/sitemap.py DEPLOY_DIR      (run from a clone with full history)

Lists every .html file in DEPLOY_DIR. Each page's <lastmod> is the UTC date of the
last commit that changed the file, so it does not depend on when the deploy runs.
A page with no commit, and every page when the clone is shallow (where each file
would get the date of HEAD), is listed without a <lastmod>.

Standard library only. .github/workflows/deploy.yml runs it.
"""

import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE_URL = "https://austegard.com"


def git(root, *args):
    return subprocess.run(["git", "-C", str(root), "-c", "core.quotePath=off", *args],
                          capture_output=True, text=True, encoding="utf-8", check=True).stdout


def last_commit_dates(root):
    """{path: "YYYY-MM-DD"} for every .html file in history, or None in a shallow clone."""
    if git(root, "rev-parse", "--is-shallow-repository").strip() != "false":
        return None
    newest = {}
    stamp = 0
    # --no-renames: following renames compares file contents, which a blobless clone would
    # have to download one by one.
    for line in git(root, "log", "--no-renames", "--name-only", "--format=%x00%ct", "--", "*.html").splitlines():
        if line.startswith("\0"):
            stamp = int(line[1:])
        elif line:
            newest[line] = max(stamp, newest.get(line, 0))
    return {p: datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%d") for p, t in newest.items()}


def pages(deploy_dir):
    """Every .html file under deploy_dir, as sorted relative paths, skipping hidden directories."""
    out = []
    for folder, dirs, files in os.walk(deploy_dir):
        dirs[:] = [d for d in dirs if not d.startswith(".")]
        out += [Path(folder, f).relative_to(deploy_dir).as_posix() for f in files if f.endswith(".html")]
    return sorted(out)


def render(paths, dates):
    lines = ['<?xml version="1.0" encoding="UTF-8"?>',
             '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for path in paths:
        date = dates.get(path)
        lastmod = f"<lastmod>{date}</lastmod>" if date else ""
        lines.append(f"  <url><loc>{BASE_URL}/{path}</loc>{lastmod}</url>")
    return "\n".join(lines + ["</urlset>"]) + "\n"


def main(argv):
    if len(argv) != 1 or not Path(argv[0]).is_dir():
        print("usage: sitemap.py DEPLOY_DIR", file=sys.stderr)
        return 2
    deploy_dir = Path(argv[0])
    dates = last_commit_dates(ROOT)
    if dates is None:
        print("::warning::sitemap.py: this clone is shallow, so the sitemap has no lastmod dates")
        dates = {}
    found = pages(deploy_dir)
    (deploy_dir / "sitemap.xml").write_text(render(found, dates), encoding="utf-8")
    print(f"Generated sitemap.xml with {len(found)} URLs, {sum(p in dates for p in found)} dated")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
