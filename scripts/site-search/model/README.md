# Vendored Shimmer model

A copy of [minishlab/shimmer](https://huggingface.co/minishlab/shimmer) (MIT, model2vec sparse format), so the
search-index build in CI loads the model from the repo with `SparseStaticModel.from_pretrained` and never
calls the Hugging Face hub. `catalog.py` reads it: the catalog's labels and thresholds were tuned on stock Shimmer. The search index
uses the wider codebook in `../model-wide/`.

Shimmer maps each of 30,000 WordPiece tokens to a sparse code (the token itself plus a few related tokens).
Document vectors are sums of codes; queries need only the tokenizer and per-token weights, which the browser
gets from the index's `diag.u8` and `search/model/`.

To refresh: `python3 -c "from model2vec.sparse import SparseStaticModel as M; M.from_pretrained('minishlab/shimmer').save_pretrained('scripts/site-search/model')"`,
then replace this file's generated model card with this text, and re-run
`scripts/site-search/export_model.py` if the tokenizer changed.
