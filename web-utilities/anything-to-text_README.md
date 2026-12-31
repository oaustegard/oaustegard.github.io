# Anything to Text

Drop in **anything** — an image, a PDF, a document, or an audio/video recording — and
get text back. Everything runs **in your browser**: files are never uploaded, only
the models and the document converter download (once) on first use.

Each file goes to one of three engines, by type:

| Input | Engine | Output |
|---|---|---|
| Images (`png`, `jpg`, …) | OCR: **Indra OCR** (needs WebGPU) by default, **Indra Tiny** (about 1 MB, Apache-2.0, WebGPU or CPU), **Pleias-OCR** (formulas and handwriting, needs WebGPU), **OCRia-nano-1** (WebGPU lines, or Markdown tables on the CPU), PaddleOCR **PP-OCRv6** (packed on WebGPU, onnxruntime-web otherwise), **Tesseract** (fine-tuned English) or **Nemotron 3.5 Parse** (large, most layout-aware); optionally a second model to compare against | Markdown (Indra, Indra Tiny, Pleias-OCR, OCRia on the CPU, Nemotron) or text lines in reading order, with confidence |
| PDFs | pdf.js text layer when present, OCR fallback otherwise | per-page text, exact where the PDF is born-digital |
| Audio / video (`mp4`, `mov`, `mkv`, `webm`, `mp3`, `wav`, `m4a`, `flac`, `ogg`, …) | Speech-to-text: **Whisper** or **Cohere Transcribe 2 Nano** on WebGPU, or **TinyASR** on the CPU (compared below) | timestamped transcript, editable, with per-segment playback |
| Documents (`docx`, `pptx`, `xlsx`, `odt`, EPUB, HTML, LaTeX, … — full list below) | **pandoc** 3.10, the official WebAssembly build, in a web worker | Markdown (GitHub or pandoc) or plain text |

**Scan** and **Record**, under the drop zone, use the camera and the microphone instead of a file:

- **Scan** opens the camera app on a phone or tablet, and a live view with a *Take picture* button on a computer.
  OCR starts as soon as the picture is taken. Each further scan is added below the earlier ones.
- **Record** starts recording and turns into a **Stop** button, which ends the recording and starts the transcription.
  Recordings use TinyASR (about 42 MB to download) unless you have chosen a model in the menu or the address. The Transcription settings appear
  while you record, so you can change the model or language before you stop. To try a larger model afterwards, choose
  it and press Transcribe: the recording stays loaded. If a
  transcription is already running, or you have corrected the transcript on the page, the recording waits until you
  press Transcribe. Each recording gets a **Save the recording** link; recordings you do not save are lost when the
  page closes.

The browser asks for permission the first time. If it is refused, or there is no camera or microphone, the page says
so under the buttons.

**Models and licenses**, at the bottom of the page, opens a popup with the maker, license and source of every model
and of the main libraries.

Drop several files at once and the relevant sections light up independently —
e.g. a folder of scans plus one screen recording.

Routing validates by **file content, not name or the picker's type filter**. A
file whose declared type/extension doesn't identify it — e.g. an arXiv PDF a phone
saved as `2401.12345` with no `.pdf` suffix and a generic MIME type — is sniffed by
its magic bytes after selection and, if recognized (PDF or a supported image
format), re-tagged and routed to OCR. Word, PowerPoint, Excel, EPUB and ODT files saved
without an extension are recognized by content too and routed to Documents. The file
picker imposes no `accept` filter, so these extensionless files are selectable in the
first place.

## Images & PDFs (OCR)

- **OCR model** (a dropdown above the run button). The default, **Indra OCR**
  ([datalab-to/indra-ocr](https://github.com/datalab-to/indra-ocr), 12M parameters,
  weights under Datalab's OpenRAIL-M license), writes each page as Markdown: headings,
  whole paragraphs, lists and tables, in the reading order it predicts. It corrects
  skew and 90-degree rotation first. It runs on the GPU through WebGPU, which current
  Chrome, Edge and Safari provide. The code downloads from
  [austegard.com/experiments/indra-browser](https://austegard.com/experiments/indra-browser/web/)
  and about 2.3 MB of weights from Cloudflare R2 storage on first use; models for other writing systems and its spelling-correction tables
  download only when a page needs them.
- **Indra Tiny** ([datalab-to/indra-tiny](https://huggingface.co/datalab-to/indra-tiny),
  Datalab's smallest Indra release: six models, 952 KB, code and weights under Apache-2.0)
  also writes Markdown with headings, reading order and tables, and corrects skew and rotation.
  It reads Latin, Cyrillic, Greek, Devanagari and Bengali script only, keeps running headers and
  footers, and writes math as plain characters, not LaTeX. It runs on hand-written WebGPU kernels, at about 0.4 to 1.2 s a page on a Mac, and falls back to the CPU without
  WebGPU, at tens of seconds a page. The code downloads from
  [austegard.com/experiments/indra-tiny](https://austegard.com/experiments/indra-tiny/web/)
  and the models from Cloudflare R2 storage on first use. Given the same pixels it writes the same
  Markdown as Datalab's Python package on its ten test pages; its reading accuracy has not been
  scored ([write-up](https://github.com/oaustegard/experiments/blob/main/indra-tiny/RESULTS.md)).
- **Pleias-OCR** ([PleIAs/Pleias-OCR](https://huggingface.co/PleIAs/Pleias-OCR), 28M parameters,
  MIT) is the one to try on formulas and handwriting. It writes Markdown with headings, reading order,
  tables (as HTML) and formulas (as LaTeX), and turns a sideways page. It reads Latin, Cyrillic, Greek,
  Chinese, Japanese, Korean, Arabic, Hebrew and most other major scripts. It downloads about 10 MB on
  first use and more the first time a page needs the models for formulas, handwriting or another script,
  up to 31 MB. On 480 pages of Omni Parse Bench, a test of document reading scored out of 100, it gets 66.2 and Indra 69.5; it looked
  better on formulas and handwriting and worse on tables and pages in many languages. It is an unofficial
  port ([page](https://experiments.austegard.com/pleias-ocr/web/),
  [write-up](https://github.com/oaustegard/experiments/blob/main/pleias-ocr/RESULTS.md)). It needs WebGPU;
  without it the page is read with PP-OCRv6 small.
- **OCRia-nano-1** ([llamaindex/OCRia-nano-1](https://huggingface.co/llamaindex/OCRia-nano-1),
  8.1M parameters). With WebGPU it runs from int8-packed weights on WGSL kernels with a JS port of
  LiteParse's OCR page logic: about 4 MB on first run and about 1 s per page, returning text
  lines. Without WebGPU, or with `?ocria=wasm`, it runs on the CPU in LiteParse's WebAssembly
  build, which also reads tables (rows, columns, spanning header cells), headings and lists as
  Markdown, at a few seconds per scanned page; that path downloads about 14 MB: the
  5.7 MB runtime from jsdelivr and 8 MB of int8-packed weights from
  [austegard.com/experiments/ocria-pack](https://austegard.com/experiments/ocria-pack/web/). On
  2,544 pages of Omni Parse Bench it scores 67.7 against Indra's 71.7; on tables OCRia gets 73.8 and Indra 59.9. Its weights are
  under the OCRia-nano-1 Model License, a modified OpenRAIL-M: commercial use only for
  organizations under $2M in revenue and funding, and no use in a competing document-parsing
  service; see the experiment's NOTICE.
- **PP-OCRv6** is another choice, in two sizes (tiny ~3M / small ~7M parameters).
  It returns plain text lines. With WebGPU it runs from packed int8 weights with
  hand-written WGSL kernels (the
  [ppocr-pack](https://austegard.com/experiments/ppocr-pack/web/) experiment), which
  download from there on first use: about 1.6 MB for tiny, 6.3 MB for small. Without
  WebGPU, or if the packed engine fails to load, it runs through onnxruntime-web
  from Hugging Face (6.2 MB / 31 MB; append `?ort=1` to force this path). A browser
  without WebGPU switches from Indra to PP-OCRv6 small automatically. The 50-language
  character list ships with the packs, or comes from Hugging Face on the fallback path.
- **Tesseract English, fine-tuned for scans** runs Tesseract's page layout and its LSTM
  recognizer on WebGPU, with an English model fine-tuned on document lines and receipt
  photos that cuts errors on real scans by about 30% against Google's `eng` model
  (Apache-2.0, 5 MB). English only; needs WebGPU. It comes from the
  [tesseract-gpu](https://austegard.com/experiments/tesseract-gpu/web/) experiment and
  loads from there on first use.
- **Nemotron 3.5 Parse** ([nvidia/Nemotron-3.5-Parse](https://huggingface.co/nvidia/Nemotron-3.5-Parse),
  631M parameters, OpenMDW License 1.1, tokenizer MIT) reads the whole page as one image and writes it
  block by block: a box, a class (title, section header, text, list item, table, picture, caption, page
  header or footer, ...) and Markdown text, tables included, in reading order. It runs on WebGPU from
  weights packed to 8 bits (within a point of full precision on Omni Parse Bench), 561 MB downloaded once
  and kept by the browser. On a recent laptop GPU it takes about 9 seconds to read a page and then writes about 55
  tokens a second, so a dense page takes well under a minute. It comes from the
  [nemotron-parse-pack](https://austegard.com/experiments/nemotron-parse-pack/web/) experiment.
  Without WebGPU it falls back to PP-OCRv6 small.
- **Very long pages** (a screenshot of a whole article, a long receipt, a wide strip) are cut into
  slices, because most OCR models shrink a page until its longest side fits, and the print gets too small. A page is cut when
  its long side is more than 4 times its short side (2.5 times for Nemotron). Each cut follows the emptiest path from edge to edge, so it
  runs between lines, also when the page is tilted, and a paragraph or table that a cut divides is joined again. A tall
  page with several columns of text can come out in the wrong order when it is cut; crop it to one column at a time to avoid
  that. For PP-OCRv6, this page cuts every large image into overlapping tiles. Cutting cannot be turned off ([write-up on slicing](https://github.com/oaustegard/experiments/blob/main/page-slices/RESULTS.md)).
- **PDFs are hybrid**: each page first tries pdf.js's embedded text layer (exact,
  instant, no model). Only text-less pages (scans) fall through to OCR, so a
  born-digital PDF never loads an OCR model. Any page can be forced through OCR
  with **Re-run as OCR**.
- **Rotate**: each OCRed page card has counter-clockwise and clockwise buttons (↺ ↻)
  for a scan or photo that came in sideways or upside down. The preview turns at once
  and, once the clicks stop, the page is read again with every model that is on, from
  the turned pixels, so the text, the word boxes and the exports share one frame. The
  turn is kept when results are cleared and written to the `.json` as `rotation`.
  Indra, Indra Tiny and Pleias-OCR turn a sideways page by themselves; the PP-OCRv6 and Tesseract models do not.
- **Auto-rotate** (on by default, `rot=off` in the address to disable): before a page is
  read, a PP-OCRv6 model (the primary, else the compare model; else Tesseract) checks its
  orientation on a copy of at most 1280 px. Text lines that come out taller than wide mean
  a sideways page, and the page is then read turned 90° and 270° and the more confident
  reading wins. A page that reads below 85% confidence upright is also read turned 180°,
  and that wins only by 8 points. A page that reads confidently upright costs one extra
  pass; when no verdict is clear the page is left as it is. The card says `turned N° (auto)`;
  a turn made with the buttons replaces it and is never overridden. With Indra, Indra Tiny,
  Pleias-OCR, OCRia or Nemotron alone there is no PP-OCRv6 or Tesseract model to ask, so Auto-rotate does nothing.
- **PDF layers**: by default a page is read flattened, as a viewer shows it. Every
  image is composited, including the JBIG2 and JPEG 2000 layers that compressed scans
  use for the text over a JPEG background, and filled-in form fields and FreeText notes
  are painted onto the page and their values added to the text layer. **Fields &
  annotations separately** splits each page that has annotations into two entries: the
  page content alone (the blank form) and the fields and annotations alone. The mode
  applies to PDFs added after it is set.
- Pages are read one at a time, from the moment the files are added to the last page;
  **Stop** ends the run after the page being read and **Run** goes on from there. Each
  page's render, tiles and pdf.js images are freed as soon as it is read, and only the
  previews near the screen keep a decoded image, so a long scan needs no more memory than
  a short one.
- **Exports**: copy all text, `.txt`, `.md` (Markdown when the engine writes it: Indra, Indra Tiny, Pleias-OCR,
  OCRia on the CPU or Nemotron; plain text lines otherwise), `.json` (with normalized bounding boxes and
  per-segment confidence), and `.html` (an absolutely-positioned text layer that
  preserves the original page geometry — columns and tables survive). JSON and HTML
  can be previewed in-page before download.

## Audio & Video (transcription)

The Model menu offers these. A recording made with Record starts with TinyASR, for the short download. A dropped file
gets Cohere Transcribe 2 Nano when the browser has WebGPU, and Whisper large-v3-turbo for Translate and for languages
Cohere does not have. On Auto-detect the page first identifies the language with TinyASR's identifier (about 7 MB).
Without WebGPU, files get TinyASR too. A model you choose in the menu, or name in the address, applies to both.

| Model | Download | Runs on | Languages | Translates to English | English words wrong |
|---|---|---|---|---|---|
| Whisper large-v3-turbo | 412–493 MB | WebGPU | multilingual | yes | 3.2% |
| Whisper small | 171–183 MB | WebGPU | multilingual | yes | 4.7% |
| Whisper base | 47–55 MB | WebGPU | multilingual | yes | 7.8% |
| Whisper tiny | 25–28 MB | WebGPU | multilingual | yes | 10.1% |
| Cohere Transcribe 2 Nano | 216 MB | WebGPU | 14 | no | 2.3% |
| TinyASR | 37–47 MB | CPU | 75 | no | 7.7% |

The last column is the word error rate on 600 LibriSpeech clips, with the English-optimized build for Whisper. The badge
beside the Transcribe button says whether the chosen model runs on the GPU or the CPU.

- **Whisper** downloads as compressed ("packed") weights in two builds. *English-optimized*, the default in the Build
  menu, is for English audio; *All languages* is used automatically for any other language, for translation, and for
  Auto-detect on tiny, base and small. Without WebGPU, the menu lists the larger ONNX files of the same four sizes
  (80 to 800 MB), which run on the CPU. With WebGPU it lists those only when the address names one, such as
  `?asr=onnx-turbo`.
- **Cohere Transcribe 2 Nano** (Apache-2.0, by Cohere and Cohere Labs) gives word timestamps in Arabic, German, Greek,
  English, Spanish, French, Italian, Japanese, Korean, Dutch, Polish, Portuguese, Vietnamese and Chinese. If the
  Language menu is set to another language, it uses Auto-detect and says so under the Model menu. It is not offered
  without WebGPU. Code: [cohere-transcribe-pack](https://austegard.com/experiments/cohere-transcribe-pack/web/).
- **TinyASR** (Apache-2.0, by Telegram) downloads one pack of 30–40 MB for each group of one to seven related languages,
  plus about 7 MB, once, for speech detection, punctuation and language identification. On Auto-detect it identifies
  the language from the first stretch of speech (up to 30 s), downloads that pack, and names the language in the
  transcript's summary line. It reads the whole recording in that one language, so speech in a second language comes out
  wrong. Auto-detect can also recognize languages that the Language menu does not list. Code:
  [tinyasr-web](https://github.com/oaustegard/experiments/tree/main/tinyasr-web).
- **Stop**, beside Transcribe, ends a model download, a transcription or a comparison. A transcript stopped
  partway keeps the part already made. (The Stop that Record turns into is another button: it ends the recording and
  starts the transcription.)
- **If a packed model does not load**, TinyASR takes over. For Translate, which it cannot do, the ONNX Whisper model
  of the same size does. If TinyASR does not load, the run ends with an error.
- Audio is decoded to 16 kHz mono in-page (native Web Audio for audio; `ffmpeg.wasm`
  loaded lazily for video / unsupported containers).
- **Voice-activity detection** segments speech into ≤30 s bundles, dropping silence,
  so each model call is one full-context window — less compute, cleaner boundaries.
- Live partial text streams as it decodes; the transcript is **editable inline**, and
  every segment has a **play button** that checks that span against the audio.
- Language can be auto-detected or pinned; **Translate → EN** is available with Whisper.
- **Exports**: copy, `.txt`, and `.srt` (segment ends normalized to the displayed spans).
- **Edit existing** tab: load a prior recording plus its `.srt`/`.txt`, correct the
  text against per-segment playback, and re-download — no re-transcription needed.

## Documents (pandoc)

- **Formats**: any of these comes back as Markdown or plain text: Word (`.docx`),
  PowerPoint (`.pptx`), Excel (`.xlsx`), OpenDocument text (`.odt`), EPUB, RTF, HTML, LaTeX,
  reStructuredText, Org, Jupyter notebook (`.ipynb`), CSV/TSV, Typst, DocBook, FictionBook,
  OPML, Textile, MediaWiki, Djot, AsciiDoc, Markdown, BibTeX/BibLaTeX (`.bib`) and RIS.
- **pandoc 3.10**, the official WebAssembly build (npm package `pandoc-wasm` 1.1.0), runs
  in a web worker on your device, so nothing is uploaded. It is an 11 MB download,
  fetched once, on the first document, and kept in the browser's Cache Storage.
- **Output**: Markdown (GitHub), the default; Markdown (pandoc); or Plain text.
- **Images**: **Read with OCR**, the default, sends each picture in the document (PNG,
  JPEG, GIF, BMP or WebP, at least 24 px on a side) to the on-device OCR section as a page,
  and puts what it reads where the picture was, quoted under the picture's name. While OCR
  works, the picture's place shows "reading with OCR…". Pictures that are too small, or in a format the browser cannot
  draw (EMF, WMF, TIFF, SVG), keep their alt text. The other choices are the alt text alone
  (**Alt text only**), a Markdown image link to the picture's path inside the document
  (**Keep image links**), or nothing (**Drop**). A captioned figure keeps its caption.
  Changing **Output** or **Images** converts the documents already dropped again; pictures
  already read are not sent to OCR a second time.
- **Spreadsheets** come out as one heading and one table per sheet, including workbooks
  written by openpyxl or pandas, which pandoc 3.10 cannot read unaided; the page adjusts
  them before converting.
- **Not read**: legacy binary Office files (`.doc`, `.xls`, `.ppt`) and OpenDocument
  slides and sheets (`.odp`, `.ods`) are not read by pandoc. The page says so and asks for
  `.docx`, `.pptx`, `.xlsx` or `.odt` instead. PDFs go to OCR (above).
- **Exports**: each document has its own **Copy** button. **Copy all** and **Download**
  take every converted document, each under its file name when there is more than one
  (`.md`, or `.txt` for plain text).
- **Address bar**: `?mode=doc` opens the page in Documents mode, and `docto` and `docimg`
  carry the two settings. `?pandocwasm=<url>` changes where `pandoc.wasm` is fetched from
  (by default a brotli copy on the site's R2 storage, then unpkg).

## Comparing two models

**Compare with** (in the OCR and transcription sections) reads the same input with a
second model and marks the words the two disagree on. Two models rarely make the same
mistake, so the marked words are where to look for errors.

- **OCR**: each OCRed page is read by both models from the same render, and the card shows
  the two readings side by side with the count of differences and the share of words that
  agree. The words they disagree on are also drawn on the page preview, red for the first
  model and outlined in blue for the second (click the preview to enlarge it); a word's box
  is its share of the detected line, so it is approximate. Pages taken from a PDF's
  embedded text layer are exact and are not compared. Both
  models read each page as soon as the files are added. Choosing a compare model after a run keeps the first model's readings and
  reads only with the new one; choosing another replaces the comparison. The `.json` export
  carries the second reading under `compare`.
- **Transcription**: the speech is cut into chunks of up to 30 seconds with the silence
  removed. The compare model transcribes the same chunks after the primary model, and each
  chunk gets a row with both readings and a play button for that stretch of audio
  (**Only where they differ** hides the rows that match). Chosen after a transcript is done,
  the compare model runs at once on the audio already decoded.
- The comparison ignores spacing, line breaks and Markdown markup (Indra writes Markdown,
  the other OCR models plain lines). Punctuation and case count.

## Settings in the address bar

Every setting is written to the query string as it changes, so the address bar is a link
to the exact setup. Each section's model (`ocr`, `asr`) is always written, so a shared link
names it even when it is the default; other settings are written only when they differ from
their default.

| Key | Control | Values (default first) |
|---|---|---|
| `mode` | which section the page opens on | `ocr`, `transcribe`, `doc` (none: all) |
| `ocr`, `ocr2` | OCR model, Compare with | `indra`, `tiny`, `small`, `tesseract` |
| `math` | Math as LaTeX | `auto`, `on`, `off` |
| `dpi` | PDF DPI | 200 (72-400) |
| `cols` | Columns | `auto`, `1`, `2`, `3` |
| `order` | PDF text order | `geometric`, `pdf` |
| `layers` | PDF layers | `flat`, `separate` |
| `asr`, `asr2` | Model, Compare with | `turbo`, `small`, `base`, `tiny`, `cohere` (packed, WebGPU), `tinyasr` (CPU; the default without WebGPU) or `onnx-turbo`, `onnx-small`, `onnx-base`, `onnx-tiny`; a packed Whisper name opened without WebGPU uses the ONNX model of that size; `cohere` without WebGPU opens the default model |
| `build` | Build of a packed Whisper model | `en` (English-optimized), `all` (all languages) |
| `lang` | Language | `auto`, or a code such as `de` |
| `task` | Task | `transcribe`, `translate` |
| `tab` | Transcribe or Edit existing tab | (none), `edit` |
| `docto` | Documents: Output | `gfm`, `markdown`, `plain` |
| `docimg` | Documents: Images | `ocr`, `alt`, `keep`, `drop` |

While only one section has been used, the page also writes `mode` (OCR, transcription or
documents). A link with `mode` opens the page in that mode: its section shows before any
file is added, the other sections stay hidden, and the drop zone asks for that kind of
file. **Use all modes**, under the drop zone, returns the page to taking every kind of
file, as does dropping a file of another kind; from then on the session writes no `mode`.
A link without `mode` shows at load every section whose keys it carries.

## Privacy

All processing is client-side. No file — image, document, or recording — is ever
sent to a server. After the first load the models are cached by the browser and the
tool works offline.

## Notes

- Must be served over **http(s)** (module workers don't run from `file://`). On the
  live site that's automatic.
- Best in a recent Chromium-based browser; WebGPU enables Indra and the larger
  Whisper model.
- AI-assisted build. Composited from two single-file in-browser apps; the speech engine
  is unmodified; the OCR engine gained Indra as a second model.
