"""Label accuracy of post-search entities against entity-eval.json.

    python3 scripts/post-search/eval_entities.py SNAPSHOT.bin [--gliner]

Scores the snapshot's resolved labels (senses section) per mention: a mention whose name was dropped counts as
"none". --gliner scores GLiNER's own per-mention labels instead. Reports all 100, the 60 ambiguous-name
mentions and the 40 others.
"""
import gzip
import json
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from entities import ent_key  # noqa: E402

AMBIGUOUS = {"claude", "opus", "gemini", "muninn", "sonnet", "haiku"}


def load(path):
    b = Path(path).read_bytes()
    hl = struct.unpack("<I", b[4:8])[0]
    h = json.loads(b[8:8 + hl])
    sec = lambda n: json.loads(gzip.decompress(b[8 + hl + h["sections"][n][0]: 8 + hl + h["sections"][n][0] + h["sections"][n][1]]))
    return h, sec("posts"), sec("senses") if "senses" in h["sections"] else None


def predict(h, posts, senses, rkey, mention, aliases):
    k = ent_key(mention)
    k = ent_key(aliases.get(k, {}).get("name", k))
    i = next(n for n, p in enumerate(posts) if p[0] == rkey)
    for si in senses["posts"][i]:
        if senses["senses"][si][4] == k:
            return h["labels"][senses["senses"][si][2]]
    return "none"


def main():
    snap = sys.argv[1]
    h, posts, senses = load(snap)
    items = json.loads((Path(__file__).parent / "entity-eval.json").read_text())["items"]
    over = json.loads((Path(__file__).parent / "entities.json").read_text())
    aliases = {ent_key(a): v for a, v in over.get("aliases", {}).items()}
    use_gliner = "--gliner" in sys.argv
    rows = []
    for it in items:
        pred = it["gliner"] if use_gliner else predict(h, posts, senses, it["rkey"], it["mention"], aliases)
        rows.append((ent_key(it["mention"]) in AMBIGUOUS, pred == it["gold"], it, pred))
    acc = lambda xs: f"{sum(x[1] for x in xs)}/{len(xs)} = {sum(x[1] for x in xs) / max(1, len(xs)):.0%}"
    print(f"{'GLiNER alone' if use_gliner else 'resolved'}: all {acc(rows)} · ambiguous names {acc([r for r in rows if r[0]])} · others {acc([r for r in rows if not r[0]])}")
    if "-v" in sys.argv:
        for amb, ok, it, pred in rows:
            if not ok:
                print(f"  ✗ {it['mention']!r}: gold {it['gold']}, got {pred}")


if __name__ == "__main__":
    main()
