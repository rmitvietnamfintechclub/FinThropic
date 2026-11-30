"""The token rule of the indexing job, in one place for the parser and the chunker.

Steps never import each other (one step per file), so a rule that two steps need lives here, next to
`config.py`. The model tokenizer is deliberately not a dependency: a token is estimated as
`CHARS_PER_TOKEN` characters, so 500 tokens is about 2,000 characters.
"""

from __future__ import annotations

from config import CHARS_PER_TOKEN, CHUNK_OVERLAP_RATIO, CHUNK_TARGET_TOKENS

OVERLAP_TOKENS = int(CHUNK_TARGET_TOKENS * CHUNK_OVERLAP_RATIO)
# A unit this size still fits the target after the overlap from the previous piece is added.
BUDGET_BEFORE_OVERLAP_TOKENS = CHUNK_TARGET_TOKENS - OVERLAP_TOKENS


def estimate_tokens(text: str) -> int:
    """Approximate the token count by rounding the characters up to whole tokens."""
    return -(-len(text) // CHARS_PER_TOKEN)
