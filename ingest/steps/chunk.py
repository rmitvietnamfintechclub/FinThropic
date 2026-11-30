"""Cut page or section text into chunks that keep document id, location and position.

The budget is approximate: `estimate_tokens` (from `text_budget.py`, shared with the parser) divides
the character count by `CHARS_PER_TOKEN`, so 500 tokens means about 2,000 characters, not an exact
tokenizer count. A spreadsheet block that is still over the budget (one very wide row) is split
with its label and header line repeated at the top of every piece. A chunk always comes from
one page or one section. A nearly empty divider slide folds into the previous page, so its text is
cited with the previous page number (the deliberate trade against "one chunk never spans two
pages"). A short trailing piece is appended to the chunk before it, so that chunk can exceed the
budget by the leftover (a few tokens), which is cheaper than dropping the text.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace

from config import CHUNK_TARGET_TOKENS, MIN_CHUNK_TOKENS, NEAR_EMPTY_WORDS
from models.chunk import Chunk, Context, Page, Section
from text_budget import estimate_tokens


def _split_keep(text: str, separator: str) -> list[str]:
    """Split on a separator, keeping it at the end of each piece so no text is lost."""
    parts = text.split(separator)
    pieces = [part + separator for part in parts[:-1]]
    pieces.append(parts[-1])
    return [piece for piece in pieces if piece]


def _split_to_budget(text: str, budget: int) -> list[str]:
    """Split into pieces under the budget, then pack neighbours back together greedily."""
    if estimate_tokens(text) <= budget:
        return [text]
    for separator in ("\n\n", "\n", ". ", " "):
        if separator not in text:
            continue
        pieces = _split_keep(text, separator)
        if len(pieces) < 2:
            continue
        units: list[str] = []
        for piece in pieces:
            if estimate_tokens(piece) <= budget:
                units.append(piece)
            else:
                units.extend(_split_to_budget(piece, budget))
        packed: list[str] = []
        buffer = ""
        for unit in units:
            if not buffer:
                buffer = unit
            elif estimate_tokens(buffer + unit) <= budget:
                buffer += unit
            else:
                packed.append(buffer)
                buffer = unit
        if buffer:
            packed.append(buffer)
        return [piece for piece in packed if piece.strip()]
    return [text]


def _absorb_short_pieces(pieces: list[str]) -> list[str]:
    """Append a leftover smaller than MIN_CHUNK_TOKENS to the piece before it."""
    merged: list[str] = []
    for piece in pieces:
        if merged and estimate_tokens(piece.strip()) < MIN_CHUNK_TOKENS:
            merged[-1] = merged[-1] + piece
            continue
        merged.append(piece)
    return merged


def _pieces(text: str, header: str | None) -> list[str]:
    """Split one unit to the budget; a spreadsheet block repeats its header in every piece.

    The header takes its share of the budget, but never more than half of it: a header that long
    makes the pieces run over the target instead of losing the header.
    """
    if not header or estimate_tokens(text) <= CHUNK_TARGET_TOKENS:
        return _absorb_short_pieces(_split_to_budget(text, CHUNK_TARGET_TOKENS))
    body = text.removeprefix(header).strip()
    budget = max(CHUNK_TARGET_TOKENS - estimate_tokens(header + "\n"), CHUNK_TARGET_TOKENS // 2)
    pieces = _absorb_short_pieces(_split_to_budget(body, budget))
    return [f"{header}\n{piece.strip()}" for piece in pieces if piece.strip()]


def _merge_near_empty(units: Sequence[Page | Section]) -> list[Page | Section]:
    """Fold a nearly empty page into its neighbour; sections never fold into another."""
    merged: list[Page | Section] = []
    absorbed = False
    for unit in units:
        if (
            merged
            and not absorbed
            and isinstance(unit, Page)
            and isinstance(merged[-1], Page)
            and len(unit.text.split()) < NEAR_EMPTY_WORDS
        ):
            previous = merged[-1]
            joined = f"{previous.text}\n{unit.text}".strip()
            if estimate_tokens(joined) <= CHUNK_TARGET_TOKENS:
                merged[-1] = replace(
                    previous,
                    text=joined,
                    image_count=previous.image_count + unit.image_count,
                )
                absorbed = True
                continue
        merged.append(replace(unit))
        absorbed = False
    return merged


def chunk(document_id: str, units: Sequence[Page | Section]) -> list[Chunk]:
    """Cut the units into chunks, one unit at a time, numbered across the document."""
    chunks: list[Chunk] = []
    position = 0
    for unit in _merge_near_empty(units):
        text = unit.text.strip()
        if not text:
            continue
        header = unit.header if isinstance(unit, Section) else None
        for piece in _pieces(text, header):
            body = piece.strip()
            if not body:
                continue
            chunks.append(
                Chunk(
                    document_id=document_id,
                    page=unit.number if isinstance(unit, Page) else None,
                    chunk_index=position,
                    text=body,
                    section=unit.heading_path if isinstance(unit, Section) else None,
                    sheet=unit.sheet if isinstance(unit, Section) else None,
                    row=unit.row if isinstance(unit, Section) else None,
                )
            )
            position += 1
    return chunks


class ChunkStep:
    name = "chunk"

    def run(self, ctx: Context) -> Context:
        ctx.chunks = chunk(ctx.document_id, ctx.pages)
        return ctx
