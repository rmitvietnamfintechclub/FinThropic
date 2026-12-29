import "server-only";
import type { SearchRepository } from "@/server/modules/documents";
import { KEYWORD_SEARCH_LIMIT, VECTOR_SEARCH_LIMIT } from "../../constants/chat.constants";
import type { KeywordMatch, RagChunk, RagContext, RagStep } from "../types";

function pickPassageFields(match: {
  chunkId: string;
  documentId?: string;
  documentName: string;
  text: string;
  page: number | null;
  section?: string | null;
  sheet?: string | null;
  row?: number | null;
  rowEnd?: number | null;
  version?: string | null;
}) {
  return {
    chunkId: match.chunkId,
    ...(match.documentId !== undefined ? { documentId: match.documentId } : {}),
    documentName: match.documentName,
    text: match.text,
    page: match.page,
    ...(match.section !== undefined ? { section: match.section } : {}),
    ...(match.sheet !== undefined ? { sheet: match.sheet } : {}),
    ...(match.row !== undefined ? { row: match.row } : {}),
    ...(match.rowEnd !== undefined ? { rowEnd: match.rowEnd } : {}),
    ...(match.version ? { version: match.version } : {}),
  };
}

/**
 * Vector search and keyword search in parallel, both with the access filter inside the SQL.
 *
 * Owner: AI/RAG 3. PBI-009.3 (#85).
 * Populates `vectorMatches` and `keywordMatches` via the `documents` module door so `mergeRrfStep`
 * (#84) can fuse them and cap the prompt context. `getRepository` is called once per question so
 * the database client is built per request.
 */
export function createSearchStep(getRepository: (ctx: RagContext) => SearchRepository): RagStep {
  return {
    name: "search",
    async run(ctx: RagContext): Promise<RagContext> {
      if (ctx.questionEmbedding === undefined) {
        throw new Error("search needs the question embedding: run embedQuestion first");
      }
      const repository = getRepository(ctx);
      const query = ctx.rewritten ?? ctx.question;
      const [vectorResults, keywordResults] = await Promise.all([
        repository.searchVector(ctx.questionEmbedding, VECTOR_SEARCH_LIMIT),
        repository.searchKeyword(query, KEYWORD_SEARCH_LIMIT),
      ]);
      const vectorMatches: RagChunk[] = vectorResults.map((m) => ({
        ...pickPassageFields(m),
        score: m.score,
      }));
      const keywordMatches: KeywordMatch[] = keywordResults.map((m) => ({
        ...pickPassageFields(m),
        keywordRank: m.keywordRank,
      }));
      return {
        ...ctx,
        vectorMatches,
        keywordMatches,
      };
    },
  };
}
