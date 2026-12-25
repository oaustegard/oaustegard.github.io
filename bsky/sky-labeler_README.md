# Sky Labeler

Labels Bluesky posts as you scroll, using an 11 MB decision model that runs on
your GPU in the tab, and trains each label from the answers you give it while
you browse.

Live: <https://austegard.com/bsky/sky-labeler.html>

A Chrome extension version works on bsky.app itself, logged in or not, on any feed,
profile or thread: [browser-extensions/sky-labeler](https://github.com/oaustegard/browser-extensions/tree/main/sky-labeler).
Labels export from one and import into the other.

## Using it

- **Feed**: leave the box empty for Discover, or paste a feed URL, a list URL,
  a profile URL or a handle from bsky.app. Posts load from Bluesky's public
  AppView as you scroll, so the Following timeline and search, which need a
  login, are not available.
- **Labels**: the page starts with Sentiment, Sarcasm, Shitpost, Topic and
  Rage bait, defined but untrained. `+ label` adds a yes/no label (a statement)
  or a choice label (two or more options). A label can be gated by a yes/no
  label: Sentiment is gated by Sarcasm, so a sentiment chip is struck through
  when the post is probably sarcastic.
- **Labelling**: pick the active label in the tab row, then answer under each
  post or with the keys below. Every fifth answer is held out to measure the
  spike and never trains it.
- **Training**: after every 16 new answers (adjustable under `?`), the label
  retrains in the background. It needs 8 answers with both kinds of answer
  before the first run. The panel reports held-out accuracy next to the score
  of always giving the most common answer, so a label that has learned nothing
  shows it.
- **Fast training**: a setting under `?` (or `?trainer=head` in the URL)
  trains only the decision head on a frozen encoder. It is quicker on a weak
  GPU, since each post is encoded once and later runs reuse it, and less
  accurate: on the spike creator's invoice benchmark it scored 59% against
  73% for LoRA at 64 examples.
- **Chips**: each trained label puts a chip on every post near the screen. A
  dashed chip means the model is unsure. Yes/no chips show only for yes unless
  "show no chips" is on.

| Key | Action |
| --- | --- |
| `j` / `k` | next / previous post |
| `y` / `n` | yes / no for a yes-no label |
| `1`–`9` | option of a choice label |
| `x` | clear this post's answer |
| `u` | jump to the post the model is least sure about |
| `[` / `]` | previous / next label |
| `t` | train the active label now |

`u` is the fast way to train: answers on posts near 50/50 teach the spike
more than answers on posts it already gets right. The settings dialog can
make every answer jump there.

## Model and training

Each label is a LoRA spike of 90 KB to 491 KB (see Spike size) on Ettin-17m, the frozen decision
model from [adapter-library](https://github.com/oaustegard/experiments/tree/main/adapter-library)
(4-bit token table, int8 layers, 11 MB download, cached by the browser). One
WebGPU engine scores posts and swaps spikes with one buffer write. Training
uses the in-browser WGSL trainer from
[decider-lora-creator](https://github.com/oaustegard/experiments/tree/main/decider-lora-creator);
on the Mac a 300-example run took 97 s. The page loads these modules from
`austegard.com/experiments/`; `?exp=URL` points it at another copy, on austegard.com or on
localhost only, since the page runs scripts from it.

A post becomes text for the model: its text, image and video alt text, a
link card's title and description, and a quoted post's text, cut to 1,500
characters.

Labels, answers and spikes stay in IndexedDB in this browser. `Export` saves
a label with its answers and spike as one JSON file that `import` loads, so a
trained label can be shared. A starting label's file holds its LoRA without the
shared head; version 0.4 and earlier of the extension cannot score with it, and
the label scores there again once it retrains (`t`). `Cases` exports the answers as a dataset that the
[spike creator page](https://austegard.com/experiments/decider-lora-creator/web/)
imports.

## Spike size

A spike is a LoRA adapter (44.8 KB per unit of rank) and a decision head (133 KB). A label's size depends
on how it starts:

| label | start | stored |
| --- | --- | --- |
| Sentiment, Sarcasm, Shitpost, Topic, Rage bait | a rank-2 LoRA against a head shared by the five, which stays frozen | 90 KB |
| a new yes/no label | a rank-2 LoRA and the shared head, which trains with it | 222 KB |
| a new choice label | the merge of seven general decision spikes, cut to rank 8, with their averaged head | 491 KB |

The shared head (`sky-head-v1`) was trained on Sonnet's answers to about 1,100 Bluesky posts for the five
starting labels, and the page downloads it once. The rule comes from tests on that data in PyTorch: the
frozen head ties each label's own head, rank 2 scores as well as rank 8, and with 32 to 128 answers the
shared head is the better start for a new yes/no label, while a label with many options does better
from the merge. Fast training keeps a head per label. Details:
[sky-labeler-nested-rank](https://github.com/oaustegard/experiments/blob/main/sky-labeler-nested-rank/RESULTS.md)
and the post [A Bluesky label you train yourself can fit in 90 KB](https://muninn.austegard.com/blog/a-bluesky-label-you-train-yourself-can-fit-in-90-kb.html).

## Limits

- Needs WebGPU (Chrome or Edge 113+, Safari 26) to score or train. Without
  it you can still give answers; they wait in the browser.
- No accuracy figure exists yet for any label on Bluesky posts. The held-out
  number in the panel is the only measurement, and with a few dozen answers it
  is noisy.
- A label is specific to the wording of its question and options. Editing
  them retrains the label.
- Sarcasm is hard for a 17M model. Expect the gate to catch the obvious cases
  only.
