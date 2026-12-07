# Vendored Shimmer model (wider codebook)

A rebuild of [minishlab/shimmer](https://huggingface.co/minishlab/shimmer) (MIT, model2vec sparse format),
vendored so the search-index build in CI loads it with `SparseStaticModel.from_pretrained` and never calls
the Hugging Face hub. `build_index.py --model scripts/site-search/model-wide` reads it. `catalog.py` stays on stock Shimmer in
`../model/`: with the wider codes the catalog assigns 6.5 labels per document instead of 5.3, and the extra
ones were mostly wrong in a spot check of eight documents.

Shimmer maps each of 30,000 WordPiece tokens to a sparse code: the token itself plus related tokens.
Document vectors are sums of codes. Queries need only the tokenizer and per-token weights, which the browser
gets from the index's `diag.u8` and from `search/model/`.

Stock Shimmer is a closed form of `minishlab/blink-8M`'s static embeddings. A token's code holds its 15
nearest neighbours with cosine at least 0.4. This copy keeps 15 neighbours down to cosine 0.2 and drops rows
whose query weight is under 0.1 ("hygiene"). The tokenizer and the query weights are unchanged, so
`search/model/` is the same for both. Only the document vectors differ.

On the 150 reworded site queries, hit@5 goes from 0.053 to 0.120. BEIR-4 nDCG@10 goes from 0.425 to 0.435.
Free and navigational queries are unchanged within 0.01.

Built by `oaustegard/experiments` `shimmer/codebook/build_codebook.py --neighbours 15 --min-cos 0.2 --hygiene`.
Results are in `shimmer/codebook/RESULTS.md`. To go back to stock, save `minishlab/shimmer` here with
`save_pretrained` and restore this note.
