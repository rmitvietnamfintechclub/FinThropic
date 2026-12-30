import "server-only";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { unaccent } from "@electric-sql/pglite/contrib/unaccent";
import type {
  AccessLevel,
  BilingualSearchRepository,
  ChunkMatch,
  KeywordChunkMatch,
} from "@/server/modules/documents";
import type { EvalChunkRow } from "./inputs";
import { cosine } from "./retrieval/metrics";

const REPO_ROOT = resolve(import.meta.dirname, "../../../..");
/**
 * The migrations that define keyword search, applied in order. 0012 (#301) replaces the stop-word
 * list of 0006, so the eval ranks with the same list as production. 0013 (#87) adds `section`,
 * `sheet` and `row` to the returned rows so evaluation matches production citations.
 */
const KEYWORD_MIGRATION_PATHS = [
  "supabase/migrations/0006_search_keyword.sql",
  "supabase/migrations/0012_search_stop_word_collisions.sql",
  "supabase/migrations/0013_search_keyword_citation_fields.sql",
].map((path) => resolve(REPO_ROOT, path));
/** The live site's own read rule, so a member question is searched with a member's rights (#83). */
const READ_BY_LEVEL_PATH = resolve(REPO_ROOT, "supabase/migrations/0005_read_by_level.sql");
const MAX_SQL_MATCH_COUNT = 50;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** C0 controls except tab, newline and carriage return — the same class ingest strips. */
const CONTROL_BYTES = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/;

export const RANKINGS = {
  cd0: "ts_rank_cd(c.fts_unaccent, keywords)",
  cd1: "ts_rank_cd(c.fts_unaccent, keywords, 1)",
  cd5: "ts_rank_cd(c.fts_unaccent, keywords, 5)",
  rank0: "ts_rank(c.fts_unaccent, keywords)",
  rank1: "ts_rank(c.fts_unaccent, keywords, 1)",
} as const;

export interface EvalSearchRepository extends BilingualSearchRepository {
  /** Search one copy of each text and add BM25, as the live site does (ADR 0034, ADR 0040). */
  useBilingual(): Promise<void>;
  /** Opt into the #149 migrations for the offline #302 comparison only. */
  useRanking(rank: keyof typeof RANKINGS): Promise<void>;
  /** The same search with the rights of one level: Row Level Security filters the SQL searches. */
  forLevel(level: AccessLevel): BilingualSearchRepository;
  close(): Promise<void>;
}

interface KeywordRow {
  chunk_id: string;
  document_id: string;
  document_name: string;
  chunk_text: string;
  page: number | null;
  section: string | null;
  sheet: string | null;
  row: number | null;
  keyword_rank: number;
}

/**
 * Derive a deterministic RFC 4122 v4-formatted UUID from an arbitrary eval ID so production
 * Postgres `uuid` columns and `search_chunks_keyword` run unmodified.
 */
function deterministicUuid(key: string): string {
  const bytes = createHash("sha256").update(key).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** An exported id is kept: the search picks the lowest id among copies, so a new id picks another copy. */
const rowId = (kind: "doc" | "chunk", key: string) =>
  UUID.test(key) ? key : deterministicUuid(`${kind}:${key}`);
const documentKey = (chunk: EvalChunkRow) => chunk.documentId ?? chunk.documentName;
/** A chunk with no level is readable by EBMB only, so a missing level never opens a document. */
const levelOf = (chunk: EvalChunkRow): AccessLevel => chunk.accessLevel ?? "ebmb";
const LEVELS = ["member", "ebmb"] as const;
const userIdOf = (level: AccessLevel) => deterministicUuid(`user:${level}`);

const BOOTSTRAP_SQL = `
  do $$ begin create role anon; exception when duplicate_object then null; end $$;
  do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
  do $$ begin create role service_role; exception when duplicate_object then null; end $$;
  create schema if not exists extensions;
  create extension if not exists unaccent with schema extensions;
  create function public.immutable_unaccent(input text)
  returns text
  language sql
  immutable
  parallel safe
  strict
  set search_path = ''
  as $$
    select extensions.unaccent('extensions.unaccent'::regdictionary, input)
  $$;
  create schema auth;
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table public.profiles (user_id uuid primary key, role text not null, status text not null);
  create table public.documents (
    id uuid primary key,
    name text not null,
    status text not null,
    access_level text not null
  );
  create table public.chunks (
    id uuid primary key,
    document_id uuid not null references public.documents(id),
    page integer,
    section text,
    sheet text,
    row integer,
    text text not null,
    fts_unaccent tsvector generated always as (to_tsvector('simple', public.immutable_unaccent(text))) stored
  );
  create index chunks_fts_unaccent_idx on public.chunks using gin (fts_unaccent);
  alter table public.documents enable row level security;
  alter table public.chunks enable row level security;
  grant usage on schema public, extensions, auth to authenticated;
  grant select on public.profiles, public.documents, public.chunks to authenticated;
`;

/**
 * PostgreSQL rejects U+0000 inside a `text` column with an opaque driver message
 * (`invalid byte sequence for encoding "UTF8": 0x00`). The ingest pipeline strips control
 * bytes before storage (#292); this catches an export that bypassed it, naming the document
 * and chunk instead of failing deep inside libpq.
 */
export function assertNoControlBytes(chunks: readonly EvalChunkRow[]): void {
  for (const chunk of chunks) {
    const fields = [
      ["text", chunk.text],
      ["section", chunk.section],
      ["sheet", chunk.sheet],
    ] as const;
    for (const [field, value] of fields) {
      if (typeof value === "string" && CONTROL_BYTES.test(value)) {
        throw new Error(
          `${chunk.documentName} chunk ${chunk.chunkId} carries a control byte in ${field}: the export bypassed the ingest cleaning step`,
        );
      }
    }
  }
}

/** The read rule works per document, so one level has to hold for all its chunks. */
function assertOneLevelPerDocument(chunks: readonly EvalChunkRow[]): void {
  const levels = new Map<string, AccessLevel>();
  for (const chunk of chunks) {
    const key = documentKey(chunk);
    const level = levels.get(key) ?? levelOf(chunk);
    if (level !== levelOf(chunk)) throw new Error(`${key} has chunks of two access levels`);
    levels.set(key, level);
  }
}

/**
 * In-process Postgres (`PGlite`) + exact cosine `SearchRepository` executing the real
 * `supabase/migrations/0006_search_keyword.sql` (`search_chunks_keyword` / `ts_rank_cd`), with the
 * stop-word list of `0012_search_stop_word_collisions.sql`, so
 * evaluation measures production keyword ranking without requiring Docker or a remote Supabase DB.
 */
export async function createSqlEvalSearchRepository(
  chunks: readonly EvalChunkRow[],
  chunkVectors: readonly number[][],
): Promise<EvalSearchRepository> {
  if (chunks.length !== chunkVectors.length) {
    throw new Error(
      `chunk count (${chunks.length}) does not match vector count (${chunkVectors.length})`,
    );
  }
  assertNoControlBytes(chunks);
  assertOneLevelPerDocument(chunks);

  const db = new PGlite({ extensions: { unaccent } });
  const chunkByUuid = new Map<string, EvalChunkRow>();
  const indexed = chunks.map((chunk, index) => ({ chunk, vector: chunkVectors[index] }));

  try {
    await db.exec(BOOTSTRAP_SQL);
    await db.exec(readFileSync(READ_BY_LEVEL_PATH, "utf8"));
    for (const level of LEVELS) {
      await db.query("insert into public.profiles values ($1, $2, 'active')", [
        userIdOf(level),
        level,
      ]);
    }
    for (const path of KEYWORD_MIGRATION_PATHS) {
      await db.exec(readFileSync(path, "utf8"));
    }

    await db.transaction(async (tx) => {
      const docUuids = new Map<string, string>();
      for (const { chunk } of indexed) {
        const key = documentKey(chunk);
        if (!docUuids.has(key)) {
          const docId = rowId("doc", key);
          docUuids.set(key, docId);
          await tx.query(
            "insert into public.documents (id, name, status, access_level) values ($1, $2, $3, $4)",
            [docId, chunk.documentName, "ready", levelOf(chunk)],
          );
        }
        const chunkUuid = rowId("chunk", chunk.chunkId);
        chunkByUuid.set(chunkUuid, chunk);
        await tx.query(
          "insert into public.chunks (id, document_id, page, section, sheet, row, text) values ($1, $2, $3, $4, $5, $6, $7)",
          [
            chunkUuid,
            docUuids.get(key)!,
            chunk.page ?? null,
            chunk.section ?? null,
            chunk.sheet ?? null,
            chunk.row ?? null,
            chunk.text,
          ],
        );
      }
    });
    // Without statistics Postgres plans the read rule row by row, and one search takes minutes.
    await db.exec("analyze");
  } catch (error) {
    await db.close();
    throw error;
  }

  // In benchmark mode both lists must use the same canonical UUID, even if
  // the best scoring copy is from a different document (ADR 0034).
  // A person gets the lowest id among the copies they may read, so each level has its own choice.
  const canonical = { member: new Map<string, string>(), ebmb: new Map<string, string>() };
  const ids = new Map([...chunkByUuid].map(([id, chunk]) => [chunk.chunkId, id]));
  let rankingSql: string | undefined;
  let closed = false;
  const migration = (name: string) =>
    readFileSync(resolve(REPO_ROOT, "supabase/migrations", name), "utf8");
  const queryAs = <T>(level: AccessLevel, sql: string, params: unknown[] = []) =>
    db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userIdOf(level)]);
      return (await tx.query<T>(sql, params)).rows;
    });
  const keepOneCopy = async () => {
    if (canonical.ebmb.size > 0) return;
    await db.exec(migration("20261208113000_chunk_text_hash.sql"));
    // The worker's rule and the SQL rule disagree on some special spaces, so a stored hash wins.
    const stored = [...chunkByUuid].filter(([, chunk]) => chunk.textHash !== undefined);
    await db.query(
      "update public.chunks c set text_hash = s.hash from unnest($1::uuid[], $2::text[]) s(id, hash) where c.id = s.id",
      [stored.map(([id]) => id), stored.map(([, chunk]) => chunk.textHash)],
    );
    for (const level of LEVELS) {
      const rows = await queryAs<{ id: string; chosen: string }>(
        level,
        "select id, first_value(id) over (partition by text_hash order by id) as chosen from public.chunks",
      );
      for (const row of rows) canonical[level].set(row.id, row.chosen);
    }
  };
  const toKeywordMatch = (row: KeywordRow): KeywordChunkMatch => {
    const stored = chunkByUuid.get(row.chunk_id);
    return {
      chunkId: stored?.chunkId ?? row.chunk_id,
      documentId: stored ? documentKey(stored) : row.document_id,
      documentName: row.document_name,
      text: row.chunk_text,
      page: row.page ?? null,
      ...(row.section !== null ? { section: row.section } : {}),
      ...(row.sheet !== null ? { sheet: row.sheet } : {}),
      ...(row.row !== null ? { row: row.row } : {}),
      ...(stored?.rowEnd !== undefined && stored.rowEnd !== null ? { rowEnd: stored.rowEnd } : {}),
      keywordRank: Number(row.keyword_rank),
    };
  };
  const forLevel = (level: AccessLevel): BilingualSearchRepository => ({
    async searchBm25(english, original, limit) {
      const rows = await queryAs<KeywordRow & { arm: string }>(
        level,
        "select * from public.search_chunks_bm25($1, $2, $3)",
        [english, original, limit],
      );
      const matches = (arm: string) => rows.filter((row) => row.arm === arm).map(toKeywordMatch);
      return { english: matches("en"), original: matches("original") };
    },

    async searchVector(embedding, limit) {
      const cap = Math.max(0, Math.floor(limit));
      if (!Number.isFinite(cap) || cap === 0) return [];
      const copies = canonical[level];
      let ranked = indexed
        .filter(({ chunk }) => level === "ebmb" || levelOf(chunk) === "member")
        .map(({ chunk, vector }) => ({
          chunk,
          id: ids.get(chunk.chunkId)!,
          score: cosine(embedding, vector),
        }));
      if (copies.size > 0) {
        // Same candidate cap, best score and UUID tie-breaks as the vector RPC.
        const order = (a: (typeof ranked)[number], b: (typeof ranked)[number]) =>
          b.score - a.score || a.id.localeCompare(b.id);
        const best = new Map<string, (typeof ranked)[number]>();
        for (const hit of ranked.sort(order).slice(0, Math.min(5 * cap, 250))) {
          const id = copies.get(hit.id)!;
          if (!best.has(id)) best.set(id, { id, chunk: chunkByUuid.get(id)!, score: hit.score });
        }
        ranked = [...best.values()].sort(order);
      } else {
        ranked.sort((a, b) => b.score - a.score || a.chunk.chunkId.localeCompare(b.chunk.chunkId));
      }
      return ranked.slice(0, cap).map(({ chunk, score }) => ({
        chunkId: chunk.chunkId,
        documentId: documentKey(chunk),
        documentName: chunk.documentName,
        text: chunk.text,
        page: chunk.page ?? null,
        ...(chunk.section !== undefined && chunk.section !== null
          ? { section: chunk.section }
          : {}),
        ...(chunk.sheet !== undefined && chunk.sheet !== null ? { sheet: chunk.sheet } : {}),
        ...(chunk.row !== undefined && chunk.row !== null ? { row: chunk.row } : {}),
        ...(chunk.rowEnd !== undefined && chunk.rowEnd !== null ? { rowEnd: chunk.rowEnd } : {}),
        score,
      })) satisfies ChunkMatch[];
    },

    async searchKeyword(query, limit) {
      const cap = Math.min(MAX_SQL_MATCH_COUNT, Math.floor(limit));
      if (!Number.isFinite(cap) || cap < 1) return [];
      const rows = await queryAs<KeywordRow>(
        level,
        "select chunk_id, document_id, document_name, chunk_text, page, section, sheet, row, keyword_rank from public.search_chunks_keyword($1, $2)",
        [query, cap],
      );
      return rows.map(toKeywordMatch);
    },
  });

  return {
    ...forLevel("ebmb"),
    forLevel,

    async useBilingual() {
      await keepOneCopy();
      await db.exec(migration("20261216081507_bilingual_bm25.sql"));
    },

    async useRanking(rank) {
      if (!rankingSql) {
        await keepOneCopy();
        rankingSql = migration("20261208113200_search_keyword_one_copy.sql");
        if (rankingSql.split(RANKINGS.cd0).length !== 2)
          throw new Error("unexpected keyword ranking SQL");
      }
      await db.exec(rankingSql.replace(RANKINGS.cd0, RANKINGS[rank]));
    },

    async close() {
      if (closed) return;
      closed = true;
      await db.close();
    },
  };
}
