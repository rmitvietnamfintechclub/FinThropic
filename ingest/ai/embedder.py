"""Ports and adapters for the Python side: the Embedder the steps call."""

from __future__ import annotations

import math
import os
import time
from collections import deque
from collections.abc import Callable
from typing import Any, Protocol

from config import (
    EMBEDDING_BATCH_SIZE,
    EMBEDDING_DIMENSIONS,
    EMBEDDING_MAX_ATTEMPTS,
    EMBEDDING_MAX_TOKENS_PER_CALL,
    EMBEDDING_RATE_WINDOW_SECONDS,
    EMBEDDING_TEXTS_PER_DAY,
    EMBEDDING_TEXTS_PER_MINUTE,
    EMBEDDING_TOKENS_PER_MINUTE,
)
from text_budget import estimate_tokens

TASK_DOCUMENT = "RETRIEVAL_DOCUMENT"
TASK_QUERY = "RETRIEVAL_QUERY"
_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models"
_PROVIDER = "google"
_DEFAULT_MODEL = f"{_PROVIDER}:gemini-embedding-001"
# Club documents are embedded with the paid key only (#141); there is no fallback to another key.
PAID_KEY_ENV = "GEMINI_PAID_API_KEY"

# (url, headers, payload) -> (status, body); raises TransientTransportError if no response came.
Transport = Callable[[str, dict[str, str], dict[str, Any]], tuple[int, dict[str, Any]]]


class EmbeddingError(Exception):
    """The embedder could not produce a usable vector."""


class TransientTransportError(Exception):
    """No HTTP response (timeout, connection reset): worth another attempt."""


class Embedder(Protocol):
    model: str

    def embed(self, texts: list[str], task: str) -> list[list[float]]: ...


def normalise(vector: list[float]) -> list[float]:
    """Scale a vector to unit length; the API only normalises its full 3,072 output."""
    norm = math.sqrt(sum(value * value for value in vector))
    if norm == 0.0:
        raise EmbeddingError("empty vector: cannot normalise")
    return [value / norm for value in vector]


def _google_model_name(model_id: str) -> str:
    """'google:<model>' or a bare '<model>' -> '<model>'; any other provider is a config mistake."""
    provider, separator, name = model_id.partition(":")
    if not separator:
        return model_id
    if provider != _PROVIDER:
        raise EmbeddingError(f"AI_EMBEDDING_MODEL must name the google provider, got {model_id!r}")
    return name


def _positive_int(value: int, name: str) -> int:
    if value <= 0:
        raise EmbeddingError(f"{name} must be a positive integer, got {value}")
    return value


def _positive_int_env(name: str, default: int) -> int:
    raw = os.environ.get(name)
    if raw is None or raw == "":
        return default
    try:
        parsed = int(raw)
    except ValueError as error:
        raise EmbeddingError(f"{name} must be a positive integer, got {raw!r}") from error
    if parsed <= 0:
        raise EmbeddingError(f"{name} must be a positive integer, got {raw!r}")
    return parsed


def _plan_calls(
    texts: list[str],
    token_counts: list[int],
    max_texts: int,
    max_tokens: int,
) -> list[tuple[list[str], int]]:
    """Group texts in order so each call stays within both text and token budgets."""
    calls: list[tuple[list[str], int]] = []
    current_texts: list[str] = []
    current_tokens = 0
    for text, tokens in zip(texts, token_counts, strict=True):
        if current_texts and (
            len(current_texts) >= max_texts or current_tokens + tokens > max_tokens
        ):
            calls.append((current_texts, current_tokens))
            current_texts = []
            current_tokens = 0
        current_texts.append(text)
        current_tokens += tokens
    if current_texts:
        calls.append((current_texts, current_tokens))
    return calls


class GeminiEmbedder:
    # Stored on every chunk as 'provider:model', the same string the web gateway uses (ADR 0014).
    model: str

    def __init__(
        self,
        api_key: str,
        model: str = _DEFAULT_MODEL,
        transport: Transport | None = None,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
        max_attempts: int = EMBEDDING_MAX_ATTEMPTS,
        tokens_per_minute: int = EMBEDDING_TOKENS_PER_MINUTE,
        texts_per_minute: int = EMBEDDING_TEXTS_PER_MINUTE,
        texts_per_day: int = EMBEDDING_TEXTS_PER_DAY,
        max_tokens_per_call: int = EMBEDDING_MAX_TOKENS_PER_CALL,
    ) -> None:
        self._api_model = _google_model_name(model)
        self.model = f"{_PROVIDER}:{self._api_model}"
        self._api_key = api_key
        self._transport: Transport = transport or _httpx_transport
        self._sleep = sleep
        self._clock = clock
        self._max_attempts = max_attempts
        self._tokens_per_minute = _positive_int(tokens_per_minute, "tokens_per_minute")
        self._texts_per_minute = _positive_int(texts_per_minute, "texts_per_minute")
        self._texts_per_day = _positive_int(texts_per_day, "texts_per_day")
        self._max_tokens_per_call = _positive_int(max_tokens_per_call, "max_tokens_per_call")
        self._window: deque[tuple[float, int, int]] = deque()
        self._texts_used_today = 0

    def _payload(self, texts: list[str], task: str) -> dict[str, Any]:
        return {
            "requests": [
                {
                    "model": f"models/{self._api_model}",
                    "content": {"parts": [{"text": text}]},
                    "taskType": task,
                    "outputDimensionality": EMBEDDING_DIMENSIONS,
                }
                for text in texts
            ]
        }

    def _evict_expired(self, now: float) -> None:
        cutoff = now - EMBEDDING_RATE_WINDOW_SECONDS + 1e-9
        while self._window and self._window[0][0] <= cutoff:
            self._window.popleft()

    def _wait_for_budget(self, text_count: int, token_count: int) -> None:
        while True:
            now = self._clock()
            self._evict_expired(now)
            window_texts = sum(entry[1] for entry in self._window)
            window_tokens = sum(entry[2] for entry in self._window)
            if (
                window_texts + text_count <= self._texts_per_minute
                and window_tokens + token_count <= self._tokens_per_minute
            ):
                return
            if not self._window:
                return
            wait_seconds = max(0.0, self._window[0][0] + EMBEDDING_RATE_WINDOW_SECONDS - now)
            self._sleep(wait_seconds)

    def embed(self, texts: list[str], task: str) -> list[list[float]]:
        if not texts:
            return []
        if self._texts_used_today + len(texts) > self._texts_per_day:
            raise EmbeddingError(
                f"daily embedding limit of {self._texts_per_day} texts exceeded "
                f"({self._texts_used_today} used, {len(texts)} needed)"
            )
        token_counts = [estimate_tokens(text) for text in texts]
        for tokens in token_counts:
            if tokens > self._tokens_per_minute:
                raise EmbeddingError(
                    f"single text ({tokens} estimated tokens) exceeds "
                    f"per-minute limit of {self._tokens_per_minute}"
                )

        max_texts = min(EMBEDDING_BATCH_SIZE, self._texts_per_minute)
        max_tokens = min(self._max_tokens_per_call, self._tokens_per_minute)
        vectors: list[list[float]] = []
        for batch, batch_tokens in _plan_calls(texts, token_counts, max_texts, max_tokens):
            self._wait_for_budget(len(batch), batch_tokens)
            body = self._call(self._payload(batch, task), len(batch), batch_tokens)
            self._texts_used_today += len(batch)
            values = _vectors_from(body)
            if len(values) != len(batch):
                raise EmbeddingError(f"asked for {len(batch)} embeddings, got {len(values)}")
            for vector in values:
                if len(vector) != EMBEDDING_DIMENSIONS:
                    raise EmbeddingError(
                        f"expected {EMBEDDING_DIMENSIONS} dimensions, got {len(vector)}"
                    )
                vectors.append(normalise(vector))
        return vectors

    def _call(
        self,
        payload: dict[str, Any],
        text_count: int,
        token_count: int,
    ) -> dict[str, Any]:
        # The key goes in a header, never the URL: HTTP clients log URLs at INFO.
        url = f"{_ENDPOINT}/{self._api_model}:batchEmbedContents"
        headers = {"x-goog-api-key": self._api_key}
        last = "no attempt made"
        attempts_made = 0
        for attempt in range(1, self._max_attempts + 1):
            attempts_made = attempt
            self._window.append((self._clock(), text_count, token_count))
            try:
                status, body = self._transport(url, headers, payload)
            except TransientTransportError as error:
                last = f"no response: {error}"
            else:
                if status == 200:
                    return body
                last = f"status {status}: {body}"
                if status != 429 and status < 500:
                    break
            if attempt < self._max_attempts:
                self._sleep(2**attempt)
        plural = "attempt" if attempts_made == 1 else "attempts"
        raise EmbeddingError(f"embedding failed after {attempts_made} {plural} ({last})")


def _vectors_from(body: dict[str, Any]) -> list[list[float]]:
    embeddings = body.get("embeddings")
    if not isinstance(embeddings, list):
        raise EmbeddingError(f"response has no 'embeddings' list: {str(body)[:200]}")
    vectors: list[list[float]] = []
    for item in embeddings:
        values = item.get("values") if isinstance(item, dict) else None
        if not isinstance(values, list):
            raise EmbeddingError(f"embedding without 'values': {str(item)[:200]}")
        vectors.append(values)
    return vectors


def _httpx_transport(
    url: str, headers: dict[str, str], payload: dict[str, Any]
) -> tuple[int, dict[str, Any]]:
    import httpx

    try:
        response = httpx.post(url, headers=headers, json=payload, timeout=30)
    except httpx.TransportError as error:
        raise TransientTransportError(type(error).__name__) from error
    try:
        parsed = response.json() if response.content else {}
    except ValueError:
        parsed = {"error": response.text[:200]}  # a proxy's HTML error page, for example
    body: dict[str, Any] = parsed if isinstance(parsed, dict) else {"error": str(parsed)[:200]}
    return response.status_code, body


class FakeEmbedder:
    """Deterministic, normalised, no network: what the unit tests use."""

    model = "fake-embedder"

    def embed(self, texts: list[str], task: str) -> list[list[float]]:
        vectors: list[list[float]] = []
        for text in texts:
            seed = sum(ord(character) for character in text) or 1
            raw = [((seed + index) % 89) / 89 for index in range(EMBEDDING_DIMENSIONS)]
            vectors.append(normalise(raw))
        return vectors


def configured_embedding_model() -> str:
    """The 'provider:model' string configured by env, without requiring the paid key."""
    raw = os.environ.get("AI_EMBEDDING_MODEL", _DEFAULT_MODEL)
    return f"{_PROVIDER}:{_google_model_name(raw)}"


def paid_api_key() -> str:
    """The paid Gemini key; the free key is for developers' sample data, never club documents."""
    api_key = os.environ.get(PAID_KEY_ENV)
    if not api_key:
        raise EmbeddingError(
            f"{PAID_KEY_ENV} is not set: club documents are embedded with the paid key only"
        )
    return api_key


def build_embedder() -> Embedder:
    """Read the environment at run time, never at import time (see D9)."""
    api_key = paid_api_key()
    return GeminiEmbedder(
        api_key=api_key,
        model=os.environ.get("AI_EMBEDDING_MODEL", _DEFAULT_MODEL),
        tokens_per_minute=_positive_int_env(
            "EMBEDDING_TOKENS_PER_MINUTE", EMBEDDING_TOKENS_PER_MINUTE
        ),
        texts_per_minute=_positive_int_env(
            "EMBEDDING_TEXTS_PER_MINUTE", EMBEDDING_TEXTS_PER_MINUTE
        ),
        texts_per_day=_positive_int_env("EMBEDDING_TEXTS_PER_DAY", EMBEDDING_TEXTS_PER_DAY),
    )
