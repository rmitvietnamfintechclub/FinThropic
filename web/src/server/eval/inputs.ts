import "server-only";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { InputError, parseJsonl } from "./retrieval/inputs";

export { InputError, parseJsonl };

const positiveInt = z.int().positive();
const nonEmptyText = z.string().trim().min(1);

/**
 * Full pipeline chunk schema (camelCase): supports PDF (`page`), DOCX (`section`),
 * XLSX (`sheet` + `row`/`rowEnd`), and CSV (`row`/`rowEnd`).
 */
export const evalChunkRowSchema = z
  .object({
    chunkId: z.string().min(1),
    documentName: z.string().min(1),
    text: nonEmptyText,
    embedText: nonEmptyText.optional(),
    page: positiveInt.nullable().optional(),
    section: nonEmptyText.nullable().optional(),
    sheet: nonEmptyText.nullable().optional(),
    row: positiveInt.nullable().optional(),
    rowEnd: positiveInt.nullable().optional(),
  })
  .refine(
    (value) =>
      (value.page !== null && value.page !== undefined) ||
      (value.section !== null && value.section !== undefined) ||
      (value.row !== null && value.row !== undefined),
    "chunk must provide at least one location: page, section, or row",
  );

/**
 * Gold answer location per PBI-012 / docs/MODELS.md: a document plus page, section, or
 * row (with optional sheet). Never references a chunkId so chunk tuning stays comparable.
 */
export const evalGoldSchema = z
  .strictObject({
    documentName: z.string().min(1),
    page: positiveInt.optional(),
    section: nonEmptyText.optional(),
    sheet: nonEmptyText.optional(),
    row: positiveInt.optional(),
  })
  .refine((value) => !(value.sheet !== undefined && value.row === undefined), "sheet requires row")
  .refine((value) => {
    const families = [
      value.page !== undefined,
      value.section !== undefined,
      value.row !== undefined,
    ].filter(Boolean).length;
    return families === 1;
  }, "gold must name exactly one location: page, section, or row (with optional sheet)");

export const evalHistoryTurnSchema = z.object({
  role: z.enum(["user", "assistant"]),
  text: nonEmptyText,
});

export const evalQuestionRowSchema = z.object({
  id: z.string().min(1),
  question: nonEmptyText,
  history: z.array(evalHistoryTurnSchema).optional(),
  /** null marks a no-answer question where only FALLBACK_REPLY passes. */
  gold: evalGoldSchema.nullable(),
  language: z.enum(["en", "vi", "mixed"]).optional(),
  /** The same question in English and Vietnamese shares one pairId (#467). */
  pairId: nonEmptyText.optional(),
  expectedLanguage: z.enum(["en", "vi"]).optional(),
  typedWithoutDiacritics: z.boolean().optional(),
  expectedAnswer: nonEmptyText.nullable().optional(),
  expectedFacts: z.array(nonEmptyText).optional(),
});

export type EvalChunkRow = z.infer<typeof evalChunkRowSchema>;
export type EvalGold = z.infer<typeof evalGoldSchema>;
export type EvalHistoryTurn = z.infer<typeof evalHistoryTurnSchema>;
export type EvalQuestionRow = z.infer<typeof evalQuestionRowSchema>;

function normalizeSection(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

const SHEET_RANGE_PATTERN = /\[[^,\]]+,\s*rows\s+(\d+)-(\d+)\]/;

/**
 * Resolve the inclusive 1-based data row range covered by a spreadsheet chunk,
 * reading `[<sheet or CSV>, rows <first>-<last>]` when `rowEnd` is not stored separately.
 */
export function extractRowRange(
  chunk: Pick<EvalChunkRow, "row" | "rowEnd" | "text">,
): { start: number; end: number } | null {
  const match = SHEET_RANGE_PATTERN.exec(chunk.text);
  const start = chunk.row ?? (match ? Number(match[1]) : null);
  if (start === null) return null;
  const end = chunk.rowEnd ?? (match ? Number(match[2]) : start);
  return { start, end: Math.max(start, end) };
}

/** True when a chunk sits at the question's gold document and page, section, or sheet+row range. */
export function matchesGold(
  chunk: Pick<
    EvalChunkRow,
    "documentName" | "page" | "section" | "sheet" | "row" | "rowEnd" | "text"
  >,
  gold: EvalGold,
): boolean {
  if (chunk.documentName !== gold.documentName) return false;
  if (gold.page !== undefined) return chunk.page === gold.page;
  if (gold.section !== undefined) {
    return normalizeSection(chunk.section) === normalizeSection(gold.section);
  }
  if (gold.row !== undefined) {
    if (gold.sheet !== undefined && chunk.sheet !== gold.sheet) return false;
    const range = extractRowRange(chunk);
    return range !== null && gold.row >= range.start && gold.row <= range.end;
  }
  return false;
}

function findDuplicates(values: string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) repeated.add(value);
    seen.add(value);
  }
  return [...repeated];
}

function formatGoldLocation(gold: EvalGold): string {
  if (gold.page !== undefined) return `${gold.documentName} page ${gold.page}`;
  if (gold.section !== undefined) return `${gold.documentName} section "${gold.section}"`;
  return gold.sheet !== undefined
    ? `${gold.documentName} ${gold.sheet} row ${gold.row}`
    : `${gold.documentName} row ${gold.row}`;
}

/** Validate uniqueness of IDs and confirm every gold location matches at least one chunk. */
export function checkEvalInputs(chunks: EvalChunkRow[], questions: EvalQuestionRow[]): void {
  const problems: string[] = [];
  for (const id of findDuplicates(chunks.map((chunk) => chunk.chunkId))) {
    problems.push(`chunks: duplicate chunkId "${id}"`);
  }
  for (const id of findDuplicates(questions.map((question) => question.id))) {
    problems.push(`questions: duplicate id "${id}"`);
  }
  for (const { id, gold } of questions) {
    if (gold && !chunks.some((chunk) => matchesGold(chunk, gold))) {
      problems.push(`questions: "${id}": gold ${formatGoldLocation(gold)} matches no chunk`);
    }
  }
  problems.push(...findPairProblems(questions));
  if (problems.length > 0) throw new InputError(problems);
}

/** A pair is one English and one Vietnamese row with the same gold, or its score means nothing. */
function findPairProblems(questions: readonly EvalQuestionRow[]): string[] {
  const pairs = Map.groupBy(
    questions.filter((question) => question.pairId !== undefined),
    (question) => question.pairId,
  );
  const problems: string[] = [];
  for (const [pairId, rows] of pairs) {
    const languages = rows.map((row) => row.language).sort();
    if (languages.join() !== "en,vi") {
      problems.push(`questions: pair "${pairId}" needs exactly one en and one vi row`);
    } else if (!isDeepStrictEqual(rows[0]?.gold, rows[1]?.gold)) {
      problems.push(`questions: pair "${pairId}" has two different golds`);
    }
  }
  return problems;
}
