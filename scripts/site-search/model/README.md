# Vendored Shimmer model (stock), used by the catalog

A copy of [minishlab/shimmer](https://huggingface.co/minishlab/shimmer) (MIT, model2vec sparse format) as published,
which this project calls "stock". `catalog.py` loads it with `SparseStaticModel.from_pretrained` to score topic
labels against documents; the labels and their thresholds were tuned on it. The search index uses the wider
codebook in `../model-wide/`. Both copies are in the repo so the CI build never calls the Hugging Face hub.

Shimmer maps each of 30,000 WordPiece tokens to a sparse code (the token itself plus a few related tokens).
Document vectors are sums of codes; queries need only the tokenizer and per-token weights, which the browser
gets from the index's `diag.u8` (each token's own weight, quantized) and `search/model/`.

To refresh: `python3 -c "from model2vec.sparse import SparseStaticModel as M; M.from_pretrained('minishlab/shimmer').save_pretrained('scripts/site-search/model')"`,
then replace the generated model card with this text. If the tokenizer changed, re-run
`scripts/site-search/export_model.py`, which writes the browser's tokenizer files to `search/model/`.
