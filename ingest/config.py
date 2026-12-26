"""Settings for the indexing job. Secrets come from environment variables, never from code."""

import os

EMBEDDING_DIMENSIONS = 768
# S2 tuning (#220): 300-token chunk target with 20% overlap so v2 chunks re-index.
# #455 cleans stored text (control bytes, emojis, wraps, spaced letters) so old chunks re-index.
# v5 reads pages whose words are pictures or outlines with OCR (ADR 0043).
PIPELINE_VERSION = "v5"
EMBEDDING_BATCH_SIZE = 100  # max texts per batchEmbedContents API call
EMBEDDING_MAX_TOKENS_PER_CALL = 25_000  # estimated token cap per embedding call
EMBEDDING_TOKENS_PER_MINUTE = 30_000  # free-key TPM limit; paid key raises via env
EMBEDDING_TEXTS_PER_MINUTE = 100  # free-key RPM limit (1 text = 1 request); paid key raises via env
EMBEDDING_TEXTS_PER_DAY = (
    1_000  # free-key per-run cap (resets each process, not a calendar day); paid key raises via env
)
EMBEDDING_RATE_WINDOW_SECONDS = 60.0  # sliding window length for per-minute pacing
EMBEDDING_MAX_ATTEMPTS = 3  # retries only 429/5xx; a bad request fails at once
PROCESSING_LOCK_TIMEOUT_SECONDS = (
    1800  # 30 min; locks older than this are dead after a crash (#300)
)
CHUNK_TARGET_TOKENS = 300
CHUNK_OVERLAP_RATIO = 0.2  # share of the target repeated from the previous piece
CHARS_PER_TOKEN = 4  # approximation: the tokenizer is not a dependency, 300 tokens is ~1,200 chars
MIN_CHUNK_TOKENS = 5  # a smaller leftover piece is appended to the piece before it
LOW_TEXT_WORDS = 25  # a page with pictures and fewer words than this gets a warning
OCR_BELOW_LETTERS = 200  # a page with fewer letters than this, and a picture, is read with OCR
OCR_MIN_GAIN = 100  # OCR text must beat twice the page's own letters by this much
OCR_DPI = 200  # enough for 10 pt text; about 3 seconds a page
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


def processing_lock_timeout_seconds() -> int:
    """Return the stale-lock age limit in seconds, failing loudly on invalid env overrides."""
    raw = os.environ.get("PROCESSING_LOCK_TIMEOUT_SECONDS")
    if raw is None or not raw.strip():
        return PROCESSING_LOCK_TIMEOUT_SECONDS
    try:
        parsed = int(raw.strip())
    except ValueError as exc:
        raise ValueError(
            f"PROCESSING_LOCK_TIMEOUT_SECONDS must be a positive integer, got {raw!r}"
        ) from exc
    if parsed <= 0:
        raise ValueError(f"PROCESSING_LOCK_TIMEOUT_SECONDS must be a positive integer, got {raw!r}")
    return parsed
