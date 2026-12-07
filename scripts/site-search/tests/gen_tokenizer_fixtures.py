#!/usr/bin/env python3
"""Generate the fixtures for tokenizer_parity.mjs from the Python reference.

Every case is a string with what model2vec 0.12.1 makes of it:

  ids  SparseStaticModel.tokenize([text])        the token ids, as the model encodes them
  q    SparseStaticModel.encode_query([text])    the query weights, float32, in ascending token id

The ids of a query are the sorted distinct ids of `ids`; that is asserted here against the CSR row the
reference returns, so the fixture stores only the weights.

Categories (a case belongs to one):
  english, code, norwegian, emoji, cjk, punct, long_word, whitespace, special, scripts, random_unicode,
  random_tokens, query, real_lines (lines of the experiments README/markdown files), boundary (both sides
  of every range in search/model/charclass.json), long_text (the 12,288 character cut, the 2,048 token cut)

Run (needs model2vec[sparse]; the model is read from the Hugging Face cache, force_download=False):

  python3 scripts/site-search/tests/gen_tokenizer_fixtures.py [--experiments /home/user/experiments]
                                                              [--out scripts/site-search/tests/fixtures/tokenizer_fixtures.json]

`--sweep FILE` also writes the exhaustive check: for every Unicode scalar value c, the ids of "a"+c+"b",
c, and "ab"+c+U+0301 (1.1M lines, ~25 MB); `tokenizer_parity.mjs --sweep FILE` compares them.
"""
from __future__ import annotations

import argparse
import json
import random
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
SITE = HERE.parents[2]
QUERY_PREFIX = 128
MODEL_DIR = SITE / "search" / "model"


# ---------------------------------------------------------------------------------------------------
# hand-written material

ENGLISH = [
    "The quick brown fox jumps over the lazy dog.",
    "Memory is not a database; it is a habit of retrieval.",
    "Sparse retrieval with static embeddings runs at hundreds of thousands of documents per second.",
    "It's a drop-in replacement for BM25, and it outperforms it on the majority of benchmarks.",
    "She said, \"Wait... what do you mean?\" He shrugged: \"I don't know!\"",
    "Our results (see Table 2) show a 4.2% gain; however, the variance is large (p < 0.05).",
    "Q: Why did the raven cross the road? A: To get to the other side-of-the-river.",
    "In 1969, Apollo 11 landed on the Moon; 53 years later, Artemis I flew around it.",
    "Don't panic. Bring a towel. And never, ever, trust a vogon poem.",
    "A search engine indexes pages, ranks them, and returns the best ones for a query.",
    "Cycling in Oslo: 12 km of bike lanes, three bridges, and one very steep hill.",
    "WARNING: this will delete everything -- are you sure? [y/N]",
    "Hello, World!", "hello world", "HELLO WORLD", "Hello   World", "  leading and trailing  ",
    "e.g. i.e. etc. vs. approx. no. 5, Dr. Smith, Mr. Jones, Mrs. Brown, St. Olav's",
    "The year 2024 had 366 days; 2025 has 365. Version 3.14.159 is not pi.",
    "Bluesky post-search: find the thing you half-remember from three years ago.",
    "Strava ride: 42.2 km, 1,234 m climbing, 2:15:30 moving time, avg 18.7 km/h.",
    "Tags: #python #machine-learning #nlp @oaustegard",
    "Prices rose 3.5% to $1,299.99 (EUR 1.199,00) on Tuesday.",
    "If you can't explain it simply, you don't understand it well enough.",
    "Retrieval-augmented generation is, at heart, search plus a very expensive summarizer.",
    "Sentence one. Sentence two! Sentence three? Sentence four; sentence five: done.",
    "state-of-the-art, well-known, so-called, mother-in-law, twenty-one, e-mail, T-shirt",
    "O'Brien's cat isn't here; the dogs' bowls are, and so are Charles's books.",
    "unbelievably uncharacteristically internationalization counterrevolutionaries",
    "antidisestablishmentarianism pneumonoultramicroscopicsilicovolcanoconiosis",
    "the", "a", "I", "of the and to in", "2", "42", "3.14", "1,000,000", "0x1F600", "a1b2c3",
    "Muninn remembers; Huginn thinks. Oskar writes, rewrites, and ships.",
    "What did we decide about the sparse embedder last time? Search for it.",
    "It was the best of times, it was the worst of times, it was the age of wisdom.",
    "Call me Ishmael. Some years ago -- never mind how long precisely -- having little money...",
    "To be, or not to be, that is the question: whether 'tis nobler in the mind to suffer",
]

CODE = [
    "camelCaseIdentifier", "PascalCaseIdentifier", "snake_case_identifier", "SCREAMING_SNAKE_CASE",
    "kebab-case-identifier", "dotted.module.path.name", "getHTTPResponseCode", "parseXMLDocument2Json",
    "XMLHttpRequest", "iPhone15ProMax", "OAuth2Client", "__init__", "__proto__", "_private", "$jquery",
    "loadShimmer(baseUrl)", "encodeQuery(text) -> Map<id, weight>", "const x = (a, b) => a + b;",
    "for (let i = 0; i < n; i++) { sum += arr[i]; }", "if (x !== null && y >= 10) return x ?? y;",
    "def tokenize(self, text: str) -> list[int]:", "import numpy as np", "from scipy.sparse import csr_matrix",
    "SELECT id, name FROM users WHERE age > 30 ORDER BY name DESC LIMIT 10;",
    "git commit -m 'fix: handle NBSP' && git push origin main", "pip install \"model2vec[sparse]>=0.12.1\"",
    "curl -sS -o /dev/null -w \"%{http_code}\\n\" -L https://huggingface.co/minishlab/shimmer/resolve/main/config.json",
    "/usr/local/lib/python3.13/site-packages/model2vec/sparse.py", "C:\\Users\\oskar\\Documents\\notes.txt",
    "~/Projects/claude-workspace/docs/failure-modes.md", "./scripts/site-search/export_model.py",
    "../../search/model/vocab.txt", "src/components/Button.tsx:42:7", "tests/test_hook_wiring.py::test_exit_code",
    "https://github.com/oaustegard/claude-workspace/blob/main/docs/README.md?x=1&y=2#frag",
    "https://huggingface.co/minishlab/shimmer", "http://127.0.0.1:8000/index.html", "ftp://example.com/a%20b.txt",
    "mailto:oskar@austegard.com", "oskar@austegard.com", "user.name+tag@sub.example.co.uk",
    "git@github.com:oaustegard/oaustegard.github.io.git", "v1.2.3-rc.1+build.5", "1.0.0-alpha.beta",
    "sha256:19c678d93f5680294327eb08cd33d25c96c8393344e7097d7833cb039a187f5d", "5340bba846fb05cd1f1b8f027f2659f5fdbf2f06",
    "550e8400-e29b-41d4-a716-446655440000", "0xDEADBEEF", "#ff00ff", "rgba(255, 0, 128, 0.5)", "1e-9", "-1.5e+10",
    "<div class=\"a b\" id='x'>text</div>", "<!-- comment -->", "&amp; &lt; &gt; &quot; &#8212; &nbsp;",
    "{\"key\": [1, 2, {\"nested\": null}], \"ok\": true}", "key: value\nlist:\n  - one\n  - two",
    "a.b?.c[0]!.d", "x ** 2 // 3 % 4 << 5 >> 6 & 7 | 8 ^ 9 ~10", "a <= b >= c != d == e === f !== g",
    "/^[a-z0-9_-]{3,16}$/i", "\\d+\\.\\d+\\s*\\w+", "grep -rn 'foo.*bar' --include='*.py' .",
    ".class #id > li:nth-child(2n+1)::after { color: red; }", "@media (min-width: 600px) { }",
    "std::vector<std::pair<int, int>>", "Map<String, List<Integer>>", "Vec<Box<dyn Trait + Send>>",
    "fn main() -> Result<(), Box<dyn Error>> { Ok(()) }", "#include <stdio.h>", "#!/usr/bin/env python3",
    "README.md", "tokenizer_parity.mjs", "package-lock.json", "Dockerfile", ".gitignore", "a/b/c/d/e/f/g",
    "node_modules/.bin/tsc", "foo_bar-baz.qux/quux", "HTTPServer", "IOError", "ID", "UUID", "db_url", "XYZ123abc",
]

NORWEGIAN = [
    "Blåbærsyltetøy og brunost på gammelt rugbrød.", "Æ, ø og å er de tre siste bokstavene i alfabetet.",
    "ÆØÅ æøå Æøå ÅØÆ", "Hva heter du? Jeg heter Øystein Åsmundsen fra Ålesund.",
    "Kjære Sørlandet: tusen takk for sol, sommer og bærtur!", "Fjellvandring i Jotunheimen, skitur på Finnmarksvidda.",
    "Språket vårt er rikt på sammensatte ord som fjellovergangsbeskrivelse.", "Mølle, kjøkken, gjøre, være, få, gå, stå, så",
    "Åpningstider: man-fre 09:00-16:00, lør 10:00-14:00.", "Vi møtes på Grünerløkka kl. 18.30.",
    "café, naïve, résumé, façade, jalapeño, Müller, Dvořák, Łódź, İstanbul, Ærø", "crème brûlée à la carte",
    "Zażółć gęślą jaźń", "Smørrebrød og Þingvellir, Ísland, Reykjavík", "Straße, Fuß, GROSSE, ẞ",
    "a\u030a", "A\u030a", "e\u0301", "o\u0308", "u\u0308ber", "a\u030a\u0301", "n\u0303", "c\u0327",
    "Å", "\u00c5", "\u212b", "\u00e5\u0308", "ø", "Ø", "æ", "Æ", "ß", "đ", "ł", "Ł", "ı", "İ", "I", "i̇",
    "Kristiania, Christiania, København, Göteborg, Åbo, Tromsø, Bodø, Hønefoss, Mjøsa",
    "Han sa: «Hei, verden!» og gikk. Hun svarte: „Hallo!“",
    "Dette er en test av norsk tekst med tall: 1 234,56 kr (inkl. mva.).",
    "Bruk ‘enkle’ og “doble” sitattegn – og tankestrek — riktig…",
]

EMOJI = [
    "😀", "🙏", "👍🏽", "👩‍💻", "👨‍👩‍👧‍👦", "🏳️‍🌈", "🇳🇴", "🇺🇸🇬🇧", "❤️", "❤", "☺️", "✌🏻", "1️⃣", "#️⃣", "©️", "™️",
    "Great job 👍!", "I ❤️ search", "deploy 🚀 shipped 🎉 done ✅", "😀😀😀😀😀", "a😀b", "😀 a 😀", "🙏🏻🙏🏿",
    "text🤖text", "🧑‍🚀 astronaut", "⌚⌛⏰", "★☆✓✗✔✘", "→←↑↓↔", "∑∏∫√∞≈≠≤≥", "€£¥₹₿¢$", "°℃℉№℗", "♠♣♥♦♪♫",
    "\U0001f9ff\U0001fae0\U0001fae8", "\U0001fa77\U0001fa7b", "\U000e0067\U000e0062",  # newer emoji, tag characters
    "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "‼️⁉️", "⚠️ warning", "👋 hi", "hi 👋", "🔥🔥🔥 fire", "🐍 python", "🦀 rust", "🦙 llama",
]

CJK = [
    "你好，世界！", "中文分词是自然语言处理的基础。", "我喜欢搜索引擎和机器学习。", "漢字とひらがなとカタカナ",
    "こんにちは世界", "ありがとうございます", "カタカナ", "ﾊﾝｶｸｶﾀｶﾅ", "东京大学", "東京都", "한국어 텍스트 검색",
    "안녕하세요", "한글", "ᄒᆞᆫ글", "\uf900\uf901\uf902", "\U0002f800\U0002f801", "\U00020000\U00020001", "\U0002b740\U0002b81d",
    "\U0002b820", "\U0002b81f\U0002b820\U0002b91f\U0002b920", "\u3400\u4dbf\u4dc0\u4e00\u9fff\ua000", "\u3000全角スペース\u3000",
    "ＡＢＣＤ１２３４", "ｆｕｌｌｗｉｄｔｈ", "Python是一种编程语言", "search搜索search", "中a文b", "a中", "中a", "中",
    "。、！？「」『』（）【】《》〈〉〜…", "，；：？！“”‘’（）", "㈱㈲㊤㊥", "㍿㌔", "ⅠⅡⅢⅣⅤ", "①②③", "⑴⑵⑶",
    "〇一二三四五六七八九十", "日本語の検索は難しい", "検索エンジン最適化", "\u200b中\u200b文\u200b",
]

PUNCT = [
    "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~", "...", "…", "!!!???", "?!", "—–-‐‑‒―", "“quoted” ‘single’ «guillemets» ‹x›",
    "„low“ ‚single‘", "¡Hola! ¿Qué?", "¿¿¿", "‽", "§¶†‡•‣◦", "©®™℠", "( ) [ ] { } < >", "(((nested (parens)))))",
    "a,b;c:d.e!f?g", "a,,b;;c::d..e!!f??g", "a - b -- c --- d", "a_b__c___d", "a/b//c///d", "a\\b\\\\c",
    "a|b||c", "a~b~~c", "a^b^^c", "a`b``c", "$100 $$ $", "+1 +2 ++ +", "=== !== <=> =>", "<<< >>>", "@@@ ###", "%%% &&&",
    "\u2e55\u2e56\u2e57\u2e58",  # punctuation added after the reference's Unicode tables
    "\u061d\u0890\u0891\u08e2", "\u1734", "\u166d", "\u111c9",
    "\u0021\u00a1\u00a7\u00ab\u00b6\u00b7\u00bb\u00bf", "\u2010\u2011\u2012\u2013\u2014\u2015", "\u2018\u2019\u201a\u201b",
    "\u201c\u201d\u201e\u201f", "\u2020\u2021\u2022\u2023\u2024\u2025\u2026\u2027", "\u2030\u2031\u2032\u2033\u2034",
    "\u3001\u3002\u3003\u3008\u3009\u300a\u300b", "\uff01\uff02\uff03\uff04\uff05\uff06\uff07\uff08\uff09",
    "\u037e\u0387\u0589\u05be\u05c0\u05c3\u05f3\u05f4", "\u060c\u061b\u061f\u066a\u066b\u066c\u066d\u06d4",
    "\u0964\u0965\u0970", "\u0e4f\u0e5a\u0e5b", "\u2308\u2309\u230a\u230b\u2329\u232a", "\u2768\u2769\u276a\u276b",
    "word.word", "word. word", "word .word", "word . word", "word,word", "(word)", "[word]", "{word}", "<word>",
    "word's", "words'", "'word'", "\"word\"", "word-word", "word_word", "word/word", "word\\word",
    "a.b.c.d.e", "1.2.3.4.5", "a-b-c-d-e", "a_b_c_d_e", "?", "!", ".", ",", "-", "_", "'", "\"", "(", ")",
]

WHITESPACE = [
    "a\tb", "a\t\tb", "a\nb", "a\r\nb", "a\rb", "a\n\n\nb", "a\u000bb", "a\u000cb", "a\u0085b", "a\u00a0b", "a\u00a0\u00a0b",
    "a\u1680b", "a\u2000b", "a\u2001b", "a\u2002b", "a\u2003b", "a\u2004b", "a\u2005b", "a\u2006b", "a\u2007b",
    "a\u2008b", "a\u2009b", "a\u200ab", "a\u200bb", "a\u200cb", "a\u200db", "a\u200eb", "a\u200fb", "a\u2028b",
    "a\u2029b", "a\u202fb", "a\u205fb", "a\u2060b", "a\u2061b", "a\u3000b", "a\ufeffb", "a\u00adb", "a\u061cb",
    "a\u180eb", "a\u2066b\u2069", "a\u202ab\u202c", "a\ufffcb", "a\ufffdb", "\ufffd", "\ufffd\ufffd",
    "a\u0000b", "a\u0001b", "a\u0007b", "a\u0008b", "a\u001bb", "a\u001fb", "a\u007fb", "a\u0080b", "a\u0090b", "a\u009fb",
    "hello\u200bworld", "hello\u200b world", "hello \u200bworld", "hel\u200blo", "hel\u00adlo", "hel\u2060lo",
    "zero\u200bwidth\u200bspace", "non\u00a0breaking\u00a0space", "thin\u2009space", "ideographic\u3000space",
    "tab\tseparated\tvalues", "line1\nline2\r\nline3\rline4", "  \t \n \r ", " ", "\t", "\n", "\u00a0", "\u200b", "",
    "\u200b\u200b\u200b", "\ufeffBOM at start", "text with trailing BOM\ufeff", "a\u200d\u200db", "\u200d", "\u200c",
    "\ue000", "a\ue000b", "\uf8ffa", "\U000f0000", "a\U000f0000b", "\U0010ffff", "a\U0010fffdb",
    "\ufdd0", "a\ufdd0b", "\uffff", "a\ufffeb", "\U0001fffe", "a\U0001ffffb",
    "\u0378", "a\u0378b", "\u0379\u0380", "\ue0001", "\U000e0100", "a\U000e0100b", "\U000e0001", "\u0600", "a\u0600b",
    "\u0601\u0602\u0603\u0604\u0605", "\u06dd", "\u070f", "\u08e2", "\u180b\u180c\u180d", "\ufe00\ufe0f", "a\ufe0f",
    "\u2800", "\u3164", "\uffa0", "\u115f\u1160", "\u17b4\u17b5", "\u034f", "\u2063\u2064",
]

SCRIPTS = [
    "ΟΔΥΣΣΕΥΣ", "ΑΣ", "Σ", "ΣΑΣ ΑΣ. ΑΣ", "ὈΔΥΣΣΕΎΣ", "Ελληνικά είναι μια όμορφη γλώσσα", "άέήίόύώ ΆΈΉΊΌΎΏ", "ς σ",
    "Русский язык, Москва, Привет мир!", "ЁЖИК ёжик", "Київ, Україна", "Български", "Српски: ЂЉЊЋЏ",
    "İstanbul ISPARTA ıspırta", "ǅ ǈ ǋ ǲ", "ǆ Ǆ", "ŉ", "ŀ Ŀ", "ß ẞ ss SS", "ﬁ ﬂ ﬃ ﬆ", "Ǳ ǲ ǳ", "ĳ Ĳ",
    "Ⅻ ⅻ", "ⓐⒶ", "ᴀʙᴄ", "ₐₑₒ", "x² y³ H₂O", "½ ¼ ¾ ⅓", "™ ℗ ℠ ℡", "ª º", "µ μ Μ", "ʼn",
    "שלום עולם", "مرحبا بالعالم", "ٱلْعَرَبِيَّة", "فارسی", "हिन्दी भाषा", "தமிழ்", "ไทยภาษา", "ພາສາລາວ", "မြန်မာ", "ខ្មែរ",
    "ქართული", "Հայերեն", "አማርኛ", "ᓀᐦᐃᔭᐍᐏᐣ", "ᏣᎳᎩ", "ꦧꦱꦗꦮ", "ᚠᚢᚦᚨᚱᚲ", "ⴰⵣⵓⵍ", "ꜰɪɴɪꜱʜ",
    "Việt Nam: tiếng Việt, ắ ằ ẳ ẵ ặ ấ ầ ẩ ẫ ậ", "ṩ ṩ ṩ", "Z̴̢̛a̸l̷g̶o̵", "ä̈̈̈̈̈̈", "e\u0301\u0302\u0303\u0304", "\u0301", "\u0301a", "a\u0301\u0301",
    "\u0300\u0301\u0302", "\u20dd", "a\u20ddb", "a\u0488b", "\u1ab0\u1ac0\u1ace", "\u0610\u0615", "\u1dc0\u1dff",
    "ᄀ\u1161", "가", "각", "\u1100\u1161\u11a8", "ㄱㅏㄱ", "ｶﾞ", "ガ", "ヷ", "\u3099\u309a", "か\u3099",
    "ǰ ǉ", "ŧ ŋ", "ʻokina", "ʔ ʕ", "ǀǁǂǃ", "ǝ ə", "ꞵ ꞵ", "ꭰ", "\U00010400\U00010428", "\U0001d400\U0001d41a",
    "𝐀𝐛𝐜 𝒜ℬ𝒞", "𝟏𝟐𝟑", "ℌ ℍ ℎ", "℮", "∂∇∆", "ⅰⅱⅲ", "ᴬᴮ", "ꟲꟳꟴ", "\u1e9e", "\u1e9e\u1e9e", "ΐ ΰ", "ᾀ ᾈ",
]

QUERIES = [
    "sparse embedder", "memory memory memory", "search search engine engine", "how to build a search engine in javascript",
    "what is shimmer", "bm25 vs shimmer", "bluesky post search", "strava rides in norway", "cycling oslo", "raven",
    "muninn", "claude code on the web", "tree sitting", "static embeddings", "model2vec", "wordpiece tokenizer",
    "norwegian blåbær", "ærlig talt", "øl og vin", "c++ templates", "node.js fetch", "python 3.13", "rust vs go",
    "the the the the", "a a a a a a a a a a a a a a a a", "of and to in", "who what where when why how",
    "2024 2025 2026", "3.14159", "a/b/c", "path/to/file.txt", "https://austegard.com/tools", "@oaustegard", "#nlp",
    "sqrt(count) * weight", "x=1&y=2", "retrieval-augmented generation", "state of the art", "e-mail email",
    "lowercase UPPERCASE MixedCase", "naïve café résumé", "日本語 検索", "emoji 🚀 search", "   spaced   out   query   ",
    "query with, punctuation! and? marks.", "'quoted' \"phrases\" (parenthetical)", "unknownwordxyzqwerty",
    "supercalifragilisticexpialidocious", "zzzzzzzzzzzzzzzzzzzz", "search engine optimization techniques for small sites",
    "agentic coding with claude", "vector database", "inverted index", "tf idf", "sparse retrieval", "dense retrieval",
    "blog posts about machine learning", "tools", "tool notes", "answer search", "post search",
]


def vocab_pools(tokens: list[str]) -> tuple[list[str], list[str]]:
    words = [t for t in tokens if t.isascii() and t.isalpha() and len(t) >= 3 and not t.startswith("##")]
    pieces = [t[2:] for t in tokens if t.startswith("##") and len(t) > 2]
    return words, pieces


def ascii_punct_stream(rng: random.Random, n: int) -> str:
    return "".join(rng.choice("!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~") for _ in range(n))


# ---------------------------------------------------------------------------------------------------


class Cases:
    def __init__(self) -> None:
        self.items: list[tuple[str, str]] = []
        self.seen: set[str] = set()

    def add(self, category: str, text: str) -> None:
        if text in self.seen:
            return
        try:
            text.encode("utf-8")
        except UnicodeEncodeError:
            return
        self.seen.add(text)
        self.items.append((category, text))

    def extend(self, category: str, texts) -> None:
        for t in texts:
            self.add(category, t)


def read_real_lines(experiments: Path, rng: random.Random, limit: int) -> tuple[list[str], list[str]]:
    readmes = sorted(experiments.glob("*/README.md"))
    # The checkout may be sparse: when too few READMEs are there, the other markdown files stand in.
    others = sorted(p for p in experiments.rglob("*.md") if p not in set(readmes) and ".git" not in p.parts)
    files = readmes + others
    lines: list[str] = []
    for f in files:
        for line in f.read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.rstrip()
            if 12 <= len(line) <= 500:
                lines.append(line)
    lines = sorted(set(lines))
    rng.shuffle(lines)
    return lines[:limit], [str(f.relative_to(experiments)) for f in files]


def long_prose(rng: random.Random, words: list[str], n_chars: int) -> str:
    out: list[str] = []
    total = 0
    while total < n_chars:
        w = rng.choice(words)
        if rng.random() < 0.1:
            w += rng.choice([",", ".", ";", " -", "!"])
        out.append(w)
        total += len(w) + 1
    return " ".join(out)[:n_chars]


def build_cases(experiments: Path, model, seed: int) -> tuple[Cases, dict]:
    rng = random.Random(seed)
    tokens = list(model.tokens)
    words, pieces = vocab_pools(tokens)
    cases = Cases()
    n_cut = model.max_length * model.median_token_length  # 12,288 characters
    max_len = model.max_length  # 2,048 tokens
    max_word = json.loads((MODEL_DIR / "meta.json").read_text())["tokenizer"]["max_input_chars_per_word"]

    cases.extend("english", ENGLISH)
    cases.extend("code", CODE)
    cases.extend("norwegian", NORWEGIAN)
    cases.extend("emoji", EMOJI)
    cases.extend("cjk", CJK)
    cases.extend("punct", PUNCT)
    cases.extend("whitespace", WHITESPACE)
    cases.extend("scripts", SCRIPTS)
    cases.extend("query", QUERIES)

    # English from the model's own vocabulary: capitalised, punctuated, a few shouted.
    for _ in range(150):
        n = rng.randint(3, 22)
        ws = [rng.choice(words) for _ in range(n)]
        if rng.random() < 0.5:
            ws[0] = ws[0].capitalize()
        if rng.random() < 0.15:
            ws[rng.randrange(n)] = ws[rng.randrange(n)].upper()
        s = ""
        for i, w in enumerate(ws):
            s += w + (rng.choice([",", ";", ":", " -", "..."]) if i < n - 1 and rng.random() < 0.2 else "")
            s += " " if i < n - 1 else rng.choice([".", "!", "?", ""])
        cases.add("english", s)
    # numbers and units
    for _ in range(60):
        cases.add("english", f"{rng.randint(0, 99999)} {rng.choice(words)} {rng.random() * 100:.{rng.randint(0, 4)}f}% {rng.choice(['km', 'kg', 'ms', 'USD', 'GB'])}")

    # code identifiers: join vocabulary words in the styles of the ecosystem
    for _ in range(300):
        parts = [rng.choice(words) for _ in range(rng.randint(2, 5))]
        style = rng.randrange(8)
        s = [
            parts[0] + "".join(p.capitalize() for p in parts[1:]),
            "".join(p.capitalize() for p in parts),
            "_".join(parts),
            "_".join(parts).upper(),
            "-".join(parts),
            ".".join(parts),
            "/".join(parts) + rng.choice([".py", ".js", ".md", ".json", ""]),
            "https://" + parts[0] + ".com/" + "/".join(parts[1:]) + rng.choice(["", "?q=" + rng.choice(words), "#" + rng.choice(words)]),
        ][style]
        if rng.random() < 0.2:
            s += str(rng.randint(0, 999))
        cases.add("code", s)

    # Norwegian: vocabulary words with æøå, composed and decomposed
    nor_words = ["blåbær", "grønn", "sjøen", "ærlig", "øl", "ånd", "måneskinn", "kjærlighet", "høst", "vår", "sørover",
                 "nærmest", "gjøre", "bære", "tårn", "fjøs", "bjørn", "kjøtt", "søster", "brød", "ørret", "ålesund", "øye", "æresord"]
    for _ in range(120):
        ws = [rng.choice(nor_words + words[:200]) for _ in range(rng.randint(2, 9))]
        s = " ".join(ws)
        if rng.random() < 0.3:
            s = s.replace("å", "a\u030a")  # decomposed
        if rng.random() < 0.2:
            s = s.upper()
        if rng.random() < 0.2:
            s = s.capitalize() + "."
        cases.add("norwegian", s)

    # long words around max_input_chars_per_word
    for n in (1, 2, max_word - 2, max_word - 1, max_word, max_word + 1, max_word + 2, 2 * max_word, 1000):
        cases.add("long_word", "a" * n)
        cases.add("long_word", "ab" * (n // 2 + 1))
        cases.add("long_word", "x " + "z" * n + " y")
        cases.add("long_word", "0" * n)
        cases.add("long_word", "-" * n)
        if n in (max_word - 1, max_word, max_word + 1, 2 * max_word):
            cases.add("long_word", "é" * n)  # NFD doubles it, stripping the accent halves it again
            cases.add("long_word", "e\u0301" * n)
            cases.add("long_word", "İ" * n)
    for _ in range(40):  # words of exactly the limit, the limit + 1, built from pieces that exist
        for target in (max_word - 1, max_word, max_word + 1):
            w = ""
            while len(w) < target:
                p = rng.choice(words)
                w += p if len(w) + len(p) <= target else "a"
            cases.add("long_word", w[:target])
            cases.add("long_word", rng.choice(words) + " " + w[:target] + " " + rng.choice(words))
    for w in ("unhappiness" * 9, "internationalization" * 5, "supercalifragilisticexpialidocious" * 3, "hello" * 20, "hello" * 21):
        cases.add("long_word", w)
        cases.add("long_word", w.upper())

    # random token salad: pieces glued together, to exercise greedy longest match and the ## path
    for _ in range(300):
        k = rng.randint(1, 4)
        w = rng.choice(words) + "".join(rng.choice(pieces) for _ in range(k - 1))
        if rng.random() < 0.3:
            w += rng.choice(pieces)
        cases.add("random_tokens", w)
    for _ in range(250):
        ws = []
        for _ in range(rng.randint(1, 8)):
            w = rng.choice(words) + (rng.choice(pieces) if rng.random() < 0.5 else "")
            if rng.random() < 0.15:  # one character off
                i = rng.randrange(len(w))
                w = w[:i] + rng.choice("abcdefghijklmnopqrstuvwxyz0123456789'-") + w[i + 1:]
            ws.append(w)
        cases.add("random_tokens", " ".join(ws))
    for _ in range(100):  # whole vocabulary entries, raw: '##x' and the other one-character tokens included
        cases.add("random_tokens", " ".join(rng.choice(tokens[1:]) for _ in range(rng.randint(1, 10))))
    for _ in range(60):
        cases.add("random_tokens", "".join(rng.choice(tokens[1:]) for _ in range(rng.randint(2, 6))))

    # random Unicode: weighted blocks, short strings
    blocks = [
        (0x20, 0x7E, 6), (0xA0, 0xFF, 4), (0x100, 0x24F, 3), (0x250, 0x2FF, 1), (0x300, 0x36F, 3), (0x370, 0x3FF, 2),
        (0x400, 0x4FF, 2), (0x590, 0x6FF, 1), (0x900, 0xDFF, 1), (0xE00, 0xEFF, 1), (0x1100, 0x11FF, 1), (0x1E00, 0x1FFF, 2),
        (0x2000, 0x206F, 5), (0x2070, 0x209F, 1), (0x20A0, 0x20CF, 1), (0x2100, 0x218F, 1), (0x2190, 0x23FF, 2),
        (0x2460, 0x27BF, 2), (0x2800, 0x28FF, 1), (0x2E00, 0x2E7F, 2), (0x3000, 0x303F, 3), (0x3040, 0x30FF, 2),
        (0x3400, 0x4DBF, 1), (0x4E00, 0x9FFF, 3), (0xAC00, 0xD7A3, 1), (0xE000, 0xF8FF, 1), (0xF900, 0xFAFF, 1),
        (0xFE00, 0xFE0F, 1), (0xFE30, 0xFE6F, 1), (0xFF00, 0xFFEF, 2), (0xFFF0, 0xFFFF, 1), (0x10000, 0x1007F, 1),
        (0x1D400, 0x1D7FF, 1), (0x1F300, 0x1FAFF, 4), (0x20000, 0x2A6DF, 1), (0x2B740, 0x2B81F, 1), (0x2B820, 0x2CEAF, 1),
        (0x2F800, 0x2FA1F, 1), (0xE0000, 0xE01EF, 1), (0xF0000, 0xF00FF, 1), (0x30000, 0x3134F, 1),
    ]
    weights = [b[2] for b in blocks]
    for _ in range(500):
        s = ""
        for _ in range(rng.randint(1, 30)):
            lo, hi, _w = rng.choices(blocks, weights)[0]
            cp = rng.randint(lo, hi)
            if 0xD800 <= cp <= 0xDFFF:
                continue
            s += chr(cp)
            if rng.random() < 0.15:
                s += rng.choice([" ", "a", "e", "o", "-", "."])
        cases.add("random_unicode", s)
    letters = "abcdefghijklmnopqrstuvwxyzæøå"
    for _ in range(300):  # a word with one odd character inside
        w = "".join(rng.choice(letters) for _ in range(rng.randint(2, 9)))
        i = rng.randint(0, len(w))
        lo, hi, _w = rng.choices(blocks, weights)[0]
        cp = rng.randint(lo, hi)
        if not 0xD800 <= cp <= 0xDFFF:
            cases.add("random_unicode", w[:i] + chr(cp) + w[i:])
    for _ in range(150):
        cases.add("punct", ascii_punct_stream(rng, rng.randint(1, 12)))
        cases.add("punct", " ".join(rng.choice(words) + rng.choice([".", ",", "!", "?", ";", ":", "'s", ")", "(", '"']) for _ in range(rng.randint(2, 8))))

    # special tokens and sequence limits
    cases.extend("special", [
        "[UNK]", "a[UNK]b", "[UNK][UNK]", "[UNK] [UNK]", "x [UNK] y", "[unk]", "[Unk]", "[ UNK ]", "[UNK", "UNK]", "[[UNK]]",
        "[UNK]search[UNK]", "search[UNK]engine", "search [UNK] engine", "\u200b[UNK]\u200b", "[U\u200bNK]", "[UNK\u200b]",
        "[CLS] hello [SEP]", "[MASK] [PAD] [SEP] [CLS]", "<s> </s> <unk> <pad>", "[UNK]\n[UNK]", "[UNK]中[UNK]", "é[UNK]é",
        "a\u0301[UNK]\u0301b", "[UNK]\u0301", "\u0301[UNK]",
    ])
    sent = long_prose(rng, words, 400)
    for k in (0, 1, 5, 50, 200):
        cases.add("special", " ".join(ws if i != k else "[UNK]" for i, ws in enumerate(sent.split())))
    cases.add("special", "[UNK]" * 300)
    cases.add("special", "[UNK] a " * 1500)
    # sequence limits: the token cut (2,048, the unk token counts) and the character cut (12,288)
    short = [w for w in words if len(w) <= 3]  # short words keep the token cut below the character cut
    for n in (max_len - 1, max_len, max_len + 1):
        cases.add("long_text", " ".join(rng.choice(short) for _ in range(n)))
    for at in (max_len - 1, max_len):
        ws = [rng.choice(short) for _ in range(max_len + 20)]
        ws[at] = "[UNK]"
        cases.add("long_text", " ".join(ws))
        ws[at] = "z" * (max_word + 1)  # an unk word, not the literal
        cases.add("long_text", " ".join(ws))
    cases.add("long_text", "[UNK] a " * 1500)  # 3,000 tokens, half of them unk, inside 12,288 characters
    cases.add("long_text", ("z" * (max_word + 1) + " a ") * 200)
    cases.add("long_text", ("x" + "\U00020000" * 3) * 1000)  # each ideograph is an unk token
    base = long_prose(rng, words, n_cut + 200)
    for n in (n_cut - 1, n_cut, n_cut + 1):
        cases.add("long_text", base[:n])
    cases.add("long_text", "\b" * n_cut + "hello world")  # the cut comes before clean_text
    cases.add("long_text", " " * n_cut + "hello world")
    cases.add("long_text", ("search " * n_cut)[: n_cut - 4] + "[UNK] engine")  # a literal [UNK] straddling the cut
    cases.add("long_text", ("search " * n_cut)[: n_cut - 2] + "[UNK] engine")
    cases.add("long_text", ("search " * n_cut)[: n_cut - 1] + "\U0001f600 engine")  # an astral character at the cut
    cases.add("long_text", ("search " * n_cut)[: n_cut - 2] + "\U0001f600 engine")
    cases.add("long_text", ("é" + " " * 6) * 1800)  # raw characters are counted, before NFD: 1,756 tokens
    cases.add("long_text", ("e\u0301" + " " * 5) * 1800)

    # real lines from the experiments' markdown
    real, files = read_real_lines(experiments, rng, 450)
    cases.extend("real_lines", real)

    # both sides of every range of the Unicode class tables
    cc = json.loads((MODEL_DIR / "charclass.json").read_text())
    probes: set[int] = set()
    for key in ("vanish", "punct", "space", "cjk"):
        flat = cc[key]
        for lo, hi in zip(flat[0::2], flat[1::2]):
            for cp in (lo - 1, lo, hi, hi + 1):
                if 0 <= cp <= 0x10FFFF and not 0xD800 <= cp <= 0xDFFF:
                    probes.add(cp)
    for cp in sorted(probes):
        cases.add("boundary", "a" + chr(cp) + "b")
    return cases, {"real_line_files": files, "n_cut": n_cut, "max_length": max_len, "max_input_chars_per_word": max_word}


def float32_str(x: float) -> str:
    return np.format_float_positional(np.float32(x), unique=True, trim="-")


def write_sweep(model, path: Path) -> int:
    cps = [cp for cp in range(0x110000) if not 0xD800 <= cp <= 0xDFFF]
    with path.open("w", encoding="utf-8") as out:
        for start in range(0, len(cps), 50_000):
            chunk = cps[start:start + 50_000]
            a = model.tokenize([chr(c) for c in chunk])
            b = model.tokenize(["a" + chr(c) + "b" for c in chunk])
            d = model.tokenize(["ab" + chr(c) + "\u0301" for c in chunk])
            for c, x, y, z in zip(chunk, a, b, d):
                out.write(f"{c}\t{','.join(map(str, x))}\t{','.join(map(str, y))}\t{','.join(map(str, z))}\n")
    return len(cps)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--experiments", type=Path, default=Path("/home/user/experiments"))
    ap.add_argument("--out", type=Path, default=HERE / "fixtures" / "tokenizer_fixtures.json")
    ap.add_argument("--seed", type=int, default=20261207)
    ap.add_argument("--sweep", type=Path, default=None)
    args = ap.parse_args()

    import model2vec
    import tokenizers
    from model2vec.sparse import SparseStaticModel

    model = SparseStaticModel.from_pretrained("minishlab/shimmer", force_download=False)
    meta = json.loads((MODEL_DIR / "meta.json").read_text())
    cases, info = build_cases(args.experiments, model, args.seed)
    texts = [t for _, t in cases.items]

    ids = model.tokenize(texts)
    queries = model.encode_query(texts)  # csr, one row per text
    assert queries.shape == (len(texts), len(model.tokens))
    rows = []
    for i, ((category, text), row_ids) in enumerate(zip(cases.items, ids)):
        lo, hi = queries.indptr[i], queries.indptr[i + 1]
        indices, data = queries.indices[lo:hi], queries.data[lo:hi]
        assert list(indices) == sorted(set(row_ids)), f"query indices differ from the token ids for {text[:60]!r}"
        assert np.all(data > 0)
        weights = [float32_str(w) for w in data]
        # A long text has up to 2,048 distinct tokens: its ids are all stored and compared, its weights only
        # the first QUERY_PREFIX (the distinct-token count is still checked, from the ids).
        rows.append([category, text, row_ids, weights[:QUERY_PREFIX]])

    by_cat: dict[str, int] = {}
    for r in rows:
        by_cat[r[0]] = by_cat.get(r[0], 0) + 1
    header = {
        "generator": "scripts/site-search/tests/gen_tokenizer_fixtures.py",
        "seed": args.seed,
        "model": meta["model"]["repo"],
        "revision": meta["model"]["revision"],
        "model2vec": model2vec.__version__,
        "tokenizers": tokenizers.__version__,
        "cases": len(rows),
        "categories": by_cat,
        **info,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("w", encoding="utf-8") as f:
        f.write('{"header":' + json.dumps(header, ensure_ascii=True) + ',\n"cases":[\n')
        f.write(",\n".join(json.dumps(r, ensure_ascii=True, separators=(",", ":")) for r in rows))
        f.write("\n]}\n")
    print(f"{len(rows)} cases -> {args.out} ({args.out.stat().st_size} bytes)")
    for k, v in sorted(by_cat.items()):
        print(f"  {k:15s} {v}")
    if args.sweep:
        print(f"sweep: {write_sweep(model, args.sweep)} code points -> {args.sweep}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
