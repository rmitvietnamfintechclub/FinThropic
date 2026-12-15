"""Charge the maximum possible input before every HTTP attempt, including retries."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from ai.embedder import EmbeddingError, Transport, _httpx_transport

# gemini-embedding-001 only. Per text, 2048 input tokens at $0.15 per million.
MAX_NANODOLLARS = 2048 * 150
CENT = 10_000_000


class BudgetError(EmbeddingError):
    pass


@dataclass
class Budget:
    cents: int
    send: Transport = _httpx_transport
    reserved: int = 0

    def check(self, texts: int) -> None:
        if self.reserved + texts * MAX_NANODOLLARS > self.cents * CENT:
            raise BudgetError("run limit reached")

    def __call__(
        self, url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        count = len(payload["requests"])
        self.check(count)
        self.reserved += count * MAX_NANODOLLARS
        return self.send(url, headers, payload)
