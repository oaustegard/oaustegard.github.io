"""Settle post-search entity senses with Haiku and record the answers in entities.json.

    python3 scripts/post-search/adjudicate.py [--review PATH_OR_URL] [--batch 20] [--limit N] [--commit] [--dry-run]

Run from a Claude Code session, not from GitHub Actions (which has no Anthropic key, by design). It reads the
review list the nightly build publishes (entities-review.json on the bsky-post-search-data branch, or --review),
sends the senses in batches to Haiku through headless `claude -p --model haiku --effort low`, and merges the
answers into scripts/post-search/entities.json, which the next build applies:
  - not a named entity            -> "drop" gets the sense's key
  - a sense of a split name       -> "senses"[key] = {name, label}
  - a whole name                  -> "aliases"[key] = {name, label} (also merges it when the canonical name differs)
  - aliases Haiku names           -> "aliases"[alias] = {name, label}
Entries already in entities.json are kept (they may be hand edits). --commit commits the file and pushes main.
"""
from __future__ import annotations

import json
import subprocess
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from entities import LABEL_DESCRIPTIONS, ent_key  # noqa: E402

HERE = Path(__file__).parent
OVERRIDES = HERE / "entities.json"
REVIEW_URL = "https://raw.githubusercontent.com/oaustegard/oaustegard.github.io/bsky-post-search-data/entities-review.json"
LABELS = list(LABEL_DESCRIPTIONS)

SYSTEM = f"""You label named entities found in one person's social media posts (Twitter 2009-2022, Mastodon 2022-2024,
Bluesky since 2024; he writes a lot about AI, software, cycling and politics). For each entry you get a name as it was
tagged, how many posts mention it, an automatic guess, and up to five posts that mention it. Decide:
- is_entity: true only if, in these posts, the name refers to a specific named thing; false for generic words or
  phrases ("browser", "vibe coding", "accounts"), hashtags used as plain words, and tagging errors.
- canonical: the usual spelling of the name (e.g. "ChatGPT", "GPT-4", "Claude Code"), or "" when is_entity is false.
- label: exactly one of {LABELS}. Use the meaning in these posts: "Haiku", "Sonnet" and "Opus" next to Claude are
  AI models; an assistant or agent built on a model (e.g. "Muninn", a personal agent) is an AI model; a company is an
  organization even when it shares a name with its product, unless the posts mean the product.
  Label definitions: {json.dumps(LABEL_DESCRIPTIONS)}
- aliases: other spellings in the posts that mean the same thing (e.g. "gpt4" for "GPT-4"); [] if none.
Answer with only a JSON array, one object per entry, in the same order:
[{{"key": "...", "is_entity": true, "canonical": "...", "label": "...", "aliases": []}}]"""


def load_review(src):
    if src.startswith("http"):
        with urllib.request.urlopen(src, timeout=60) as r:
            return json.load(r)["senses"]
    return json.loads(Path(src).read_text())["senses"]


def ask_haiku(batch):
    entries = [{"key": s["key"], "name": s["name"], "posts": s["posts"], "guess": s["label"],
                "posts_sample": [t[:300] for t in s["samples"][:5]]} for s in batch]
    prompt = "Entries:\n" + json.dumps(entries, ensure_ascii=False, indent=1)
    cmd = ["claude", "-p", "--model", "haiku", "--effort", "low", "--tools", "", "--strict-mcp-config",
           "--no-session-persistence", "--output-format", "json", "--system-prompt", SYSTEM, prompt]
    for attempt in range(3):
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
        try:
            env = json.loads(out.stdout)
            text = env["result"].strip()
            text = text[text.index("["): text.rindex("]") + 1]
            answers = json.loads(text)
            if isinstance(answers, list):
                return answers, env.get("total_cost_usd")
        except (ValueError, KeyError, json.JSONDecodeError) as e:
            print(f"  attempt {attempt + 1} unusable ({e}); stderr: {out.stderr[:200]}", flush=True)
    return None, None


def merge(over, review, answers):
    """Merge answers into the overrides dict; existing entries win. -> number of entries added."""
    by_key = {s["key"]: s for s in review}
    aliases, drop, senses = over.setdefault("aliases", {}), over.setdefault("drop", []), over.setdefault("senses", {})
    known = set(aliases) | set(senses) | set(drop)
    added = 0
    for a in answers:
        key = a.get("key")
        s = by_key.get(key)
        if not s or key in known:
            continue
        if not a.get("is_entity"):
            drop.append(key)
            known.add(key)
            added += 1
            continue
        label = a.get("label") if a.get("label") in LABELS else s["label"]
        canonical = (a.get("canonical") or s["name"]).strip()
        if key != s.get("name_key", key):          # one sense of a split name
            senses[key] = {"name": canonical, "label": label}
        else:
            aliases[key] = {"name": canonical, "label": label}
        known.add(key)
        added += 1
        for al in a.get("aliases") or []:
            k = ent_key(al)
            if len(k) >= 2 and k not in known and k != ent_key(canonical):
                aliases[k] = {"name": canonical, "label": label}
                known.add(k)
                added += 1
    return added


def main():
    args = sys.argv[1:]
    opt = lambda name, default=None: args[args.index(name) + 1] if name in args else default
    review = load_review(opt("--review", REVIEW_URL))
    limit = int(opt("--limit", len(review)))
    size = int(opt("--batch", 20))
    over = json.loads(OVERRIDES.read_text())
    settled = set(over.get("aliases", {})) | set(over.get("senses", {})) | set(over.get("drop", []))
    todo = [s for s in review if s["key"] not in settled][:limit]
    print(f"{len(review)} senses to review, {len(todo)} not yet in entities.json", flush=True)
    answers, cost = [], 0.0
    for i in range(0, len(todo), size):
        got, c = ask_haiku(todo[i:i + size])
        if got is None:
            print(f"batch {i // size + 1}: no usable answer, skipped", flush=True)
            continue
        answers += got
        cost += c or 0.0
        print(f"batch {i // size + 1}/{(len(todo) + size - 1) // size}: {len(got)} answers, ${cost:.4f} so far", flush=True)
    added = merge(over, review, answers)
    print(f"{len(answers)} answers, {added} entries added, Haiku cost ${cost:.4f}")
    if "--dry-run" in args:
        print(json.dumps(answers[:10], indent=1, ensure_ascii=False))
        return
    over["drop"] = sorted(set(over.get("drop", [])))
    OVERRIDES.write_text(json.dumps(over, ensure_ascii=False, indent=1) + "\n")
    if "--commit" in args and added:
        repo = HERE.parent.parent
        subprocess.run(["git", "-C", str(repo), "add", str(OVERRIDES)], check=True)
        subprocess.run(["git", "-C", str(repo), "commit", "-q", "-m",
                        f"post-search: adjudicate {added} entity entries with Haiku\n\n{len(answers)} senses answered; cost ${cost:.4f}."], check=True)
        subprocess.run(["git", "-C", str(repo), "push", "origin", "HEAD:main"], check=True)


if __name__ == "__main__":
    main()
