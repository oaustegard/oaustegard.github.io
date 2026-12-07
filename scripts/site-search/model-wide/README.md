# Vendored Shimmer model (wider codebook), used by the search index

`build_index.py` encodes every passage with this model (`--model scripts/site-search/model-wide`, the default).
It is a rebuild of [minishlab/shimmer](https://huggingface.co/minishlab/shimmer) (MIT, model2vec sparse
format), vendored so the CI build never calls the Hugging Face hub.

Shimmer maps each of 30,000 WordPiece tokens to a sparse code: the token itself plus related tokens.
Document vectors are sums of codes. Queries need only the tokenizer and per-token weights, which the browser
gets from the index's `diag.u8` and from `search/model/`.

Published Shimmer ("stock") is an exact function of `minishlab/blink-8M`'s static embeddings: a token's code
holds its up to 15 nearest neighbours with cosine at least 0.4. This copy keeps 15 neighbours down to cosine
0.2, and gives tokens whose query weight is under 0.1 (punctuation, stopwords) no neighbours. `build_index.py`
separately drops those tokens from the index (`QW_CUT`). The tokenizer and the query weights are unchanged, so
`search/model/` serves both.

On the 150 reworded site queries (no content words shared with the target page), hit@5 goes from 0.053 to
0.120. BEIR-4 nDCG@10 goes from 0.425 to 0.435. Free and navigational queries are unchanged within 0.01.

`catalog.py` uses stock Shimmer in `../model/`: with the wider codes it assigns 6.5 labels per document
instead of 5.3, and the extra ones were mostly wrong in a spot check of eight documents.

Built by `oaustegard/experiments` `shimmer/codebook/build_codebook.py --neighbours 15 --min-cos 0.2 --hygiene`;
results are in `shimmer/codebook/RESULTS.md`. To index with stock Shimmer instead, pass
`--model scripts/site-search/model` to `build_index.py`.
