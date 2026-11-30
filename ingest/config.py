"""Settings for the indexing job. Secrets come from environment variables, never from code."""

import os

EMBEDDING_DIMENSIONS = 768
PIPELINE_VERSION = "v2"  # S2 generation: new chunking and enriched embed input
EMBEDDING_BATCH_SIZE = 100  # texts per request, keeps the free-key quota simple
EMBEDDING_MAX_ATTEMPTS = 3  # retries only 429/5xx; a bad request fails at once
CHUNK_TARGET_TOKENS = 500
CHUNK_OVERLAP_RATIO = 0.1  # share of the target repeated from the previous piece
CHARS_PER_TOKEN = 4  # approximation: the tokenizer is not a dependency, 500 tokens is ~2,000 chars
MIN_CHUNK_TOKENS = 5  # a smaller leftover piece is appended to the piece before it
NEAR_EMPTY_WORDS = 8  # a page below this word count is a divider, so it folds into its neighbour
LOW_TEXT_WORDS = 25  # a page with pictures and fewer words than this gets a warning
SHEET_ROWS_PER_CHUNK = 20  # data rows per spreadsheet block; the header repeats in each
SHEET_CELL_CHARS = 1000  # cap one spreadsheet cell so it cannot flood a chunk
MAX_REPEATED_LINE_WORDS = 12  # longer lines repeated on most pages are body text, not a footer
MIN_PAGES_FOR_REPEAT_RULE = 3  # below this "more than half of the pages" says nothing
ENRICH_CHUNKS = True  # prefix the embedded text with the title and heading path


def require_env(name: str) -> str:
    value = os.environ.get(name)
    if not value:
        raise RuntimeError(f"Missing environment variable: {name}")
    return value
