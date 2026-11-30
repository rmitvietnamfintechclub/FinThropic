import "server-only";
import type { ChunkMatch, KeywordChunkMatch, SearchRepository } from "@/server/modules/documents";
import type { EvalChunkRow } from "./inputs";
import { cosine } from "./retrieval/metrics";

/** Matches `public.search_stop_words()` in `supabase/migrations/0006_search_keyword.sql`. */
const SEARCH_STOP_WORDS = new Set([
  // Vietnamese, accented
  "là",
  "của",
  "và",
  "các",
  "những",
  "có",
  "không",
  "được",
  "cho",
  "với",
  "trong",
  "này",
  "đó",
  "thì",
  "mà",
  "như",
  "để",
  "về",
  "từ",
  "một",
  "cũng",
  "đã",
  "sẽ",
  "đang",
  "rất",
  "hay",
  "hoặc",
  "nếu",
  "khi",
  "bị",
  "bởi",
  "tại",
  "gì",
  "nào",
  "sao",
  "nhiêu",
  "ai",
  "đâu",
  "thế",
  "tôi",
  "bạn",
  "mình",
  "xin",
  "hỏi",
  "vui",
  "lòng",
  "ạ",
  "nhé",
  "ơi",
  "vậy",
  "nhỉ",
  "chứ",
  "nhưng",
  // Vietnamese, unaccented non-ambiguous forms
  "la",
  "cua",
  "va",
  "cac",
  "nhung",
  "khong",
  "duoc",
  "gi",
  "nao",
  "nhieu",
  // English
  "a",
  "an",
  "the",
  "is",
  "are",
  "was",
  "were",
  "be",
  "of",
  "to",
  "in",
  "on",
  "at",
  "for",
  "and",
  "or",
  "with",
  "by",
  "from",
  "about",
  "as",
  "it",
  "this",
  "that",
  "what",
  "which",
  "who",
  "whom",
  "how",
  "when",
  "where",
  "why",
  "do",
  "does",
  "did",
  "can",
  "could",
  "should",
  "would",
  "will",
  "i",
  "me",
  "my",
  "we",
  "our",
  "you",
  "your",
  "please",
  "mean",
  "means",
  "tell",
]);

function stripDiacritics(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replaceAll("đ", "d");
}

function expandTerms(text: string, dropStopWords: boolean): string[] {
  const rawTokens = text.toLowerCase().match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) ?? [];
  const terms: string[] = [];
  for (const raw of rawTokens) {
    // Strip stop words BEFORE removing accents so "đầu tư" does not lose "tư" as "từ".
    if (dropStopWords && SEARCH_STOP_WORDS.has(raw)) continue;
    const normalized = stripDiacritics(raw);
    if (!normalized) continue;
    terms.push(normalized);
    if (normalized.includes("-")) {
      for (const part of normalized.split("-")) {
        if (part && !(dropStopWords && SEARCH_STOP_WORDS.has(part))) {
          terms.push(part);
        }
      }
    }
  }
  return terms;
}

/**
 * In-memory `SearchRepository` mirroring `search_chunks_vector` (exact cosine, `0007`) and
 * `search_chunks_keyword` (stop-word removal before unaccent + OR terms, `0006`) for fast,
 * deterministic evaluation runs without requiring a live Postgres instance.
 */
export function createInMemorySearchRepository(
  chunks: readonly EvalChunkRow[],
  chunkVectors: readonly number[][],
): SearchRepository {
  if (chunks.length !== chunkVectors.length) {
    throw new Error(
      `chunk count (${chunks.length}) does not match vector count (${chunkVectors.length})`,
    );
  }

  const indexed = chunks.map((chunk, index) => {
    const terms = expandTerms(chunk.text, false);
    const counts = new Map<string, number>();
    for (const term of terms) {
      counts.set(term, (counts.get(term) ?? 0) + 1);
    }
    return {
      chunk,
      vector: chunkVectors[index],
      termCounts: counts,
      lengthNorm: Math.log2(terms.length + 2),
    };
  });

  return {
    async searchVector(embedding, limit) {
      const cap = Math.max(0, limit);
      return indexed
        .map(({ chunk, vector }) => ({
          chunkId: chunk.chunkId,
          documentId: chunk.documentName,
          documentName: chunk.documentName,
          text: chunk.text,
          page: chunk.page ?? 1,
          score: cosine(embedding, vector),
        }))
        .sort((a, b) => b.score - a.score || a.chunkId.localeCompare(b.chunkId))
        .slice(0, cap) satisfies ChunkMatch[];
    },

    async searchKeyword(query, limit) {
      const cap = Math.max(0, limit);
      const queryTerms = [...new Set(expandTerms(query, true))];
      if (queryTerms.length === 0 || cap === 0) return [];

      const ranked: KeywordChunkMatch[] = [];
      for (const item of indexed) {
        let matchedTerms = 0;
        let termHits = 0;
        for (const term of queryTerms) {
          const count = item.termCounts.get(term) ?? 0;
          if (count > 0) {
            matchedTerms += 1;
            termHits += count;
          }
        }
        if (matchedTerms === 0) continue;
        // Favor chunks matching more distinct query terms while normalizing by log length.
        const keywordRank = (matchedTerms + termHits * 0.25) / item.lengthNorm;
        ranked.push({
          chunkId: item.chunk.chunkId,
          documentId: item.chunk.documentName,
          documentName: item.chunk.documentName,
          text: item.chunk.text,
          page: item.chunk.page ?? 1,
          keywordRank,
        });
      }

      return ranked
        .sort((a, b) => b.keywordRank - a.keywordRank || a.chunkId.localeCompare(b.chunkId))
        .slice(0, cap);
    },
  };
}
