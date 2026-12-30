import "server-only";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { foldDiacritics } from "./text";
import { InputError, parseJsonl } from "./retrieval/inputs";

export { InputError, parseJsonl };

/** What a question tests, so each kind gets its own score. */
export const EVAL_CATEGORIES = [
  "lookup",
  "spreadsheet",
  "multi_turn",
  "clarification",
  "unanswerable",
  "conflict",
] as const;
export type EvalCategory = (typeof EVAL_CATEGORIES)[number];

const accessLevel = z.enum(["member", "ebmb"]);
const positiveInt = z.int().positive();
const nonEmptyText = z.string().trim().min(1);

/**
 * Full pipeline chunk schema (camelCase): supports PDF (`page`), DOCX (`section`),
 * XLSX (`sheet` + `row`/`rowEnd`), and CSV (`row`/`rowEnd`).
 */
export const evalChunkRowSchema = z.object({
  chunkId: z.string().min(1),
  documentName: z.string().min(1),
  /** Tells apart two documents with the same name. Without it the name is the id. */
  documentId: z.uuid().optional(),
  text: nonEmptyText,
  embedText: nonEmptyText.optional(),
  page: positiveInt.nullable().optional(),
  section: nonEmptyText.nullable().optional(),
  sheet: nonEmptyText.nullable().optional(),
  row: positiveInt.nullable().optional(),
  rowEnd: positiveInt.nullable().optional(),
  /** Who may read the document. Needed only for questions that name an `audience`. */
  accessLevel: accessLevel.optional(),
  /** The stored fingerprint that marks copies of one passage. Without it, the SQL rule computes it. */
  textHash: nonEmptyText.optional(),
  /** The vector stored for this passage. When every chunk has one, no chunk is embedded again. */
  embedding: z.array(z.number()).min(1).optional(),
});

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
    return families <= 1;
  }, "gold must name at most one location: page, section, or row (with optional sheet)");

export const evalHistoryTurnSchema = z.object({
  role: z.enum(["user", "assistant"]),
  text: nonEmptyText,
});

const expectedFactSchema = z.union([nonEmptyText, z.array(nonEmptyText).min(1)]);
export type ExpectedFact = z.infer<typeof expectedFactSchema>;

export const evalQuestionRowSchema = z.object({
  id: z.string().min(1),
  question: nonEmptyText,
  history: z.array(evalHistoryTurnSchema).optional(),
  category: z.enum(EVAL_CATEGORIES).optional(),
  /** Free labels, such as the set a question comes from. The report gives each its own score. */
  tags: z.array(nonEmptyText).optional(),
  /** Who asks it: the search returns only what this level may read. Without it, EBMB asks. */
  audience: accessLevel.optional(),
  /** null marks a no-answer question where only FALLBACK_REPLY passes, or a clarification question. */
  gold: evalGoldSchema.nullable(),
  language: z.enum(["en", "vi", "mixed"]).optional(),
  /** The same question in English and Vietnamese shares one pairId (#467). */
  pairId: nonEmptyText.optional(),
  expectedLanguage: z.enum(["en", "vi"]).optional(),
  typedWithoutDiacritics: z.boolean().optional(),
  expectedAnswer: nonEmptyText.nullable().optional(),
  /** Every entry must be in the answer. A list is one fact with accepted wordings. */
  expectedFacts: z.array(expectedFactSchema).optional(),
  /**
   * Passages that hold the answer, wherever they are: a chunk with every phrase of one group counts
   * as gold too. The club keeps the same rule in several documents, and any of them is a right source.
   */
  evidence: z.array(z.array(nonEmptyText).min(1)).min(1).optional(),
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
  // A short letter or minutes file has no pages, headings or rows, so its gold is the document.
  return !chunk.page && !chunk.section && !chunk.row;
}

const foldText = (text: string) => foldDiacritics(text).replaceAll(/[^\p{L}\p{N}%]+/gu, " ");

/** True when the chunk is the question's gold, or its text holds one whole group of `evidence`. */
export function holdsAnswer(
  chunk: Parameters<typeof matchesGold>[0],
  question: Pick<EvalQuestionRow, "gold" | "evidence">,
): boolean {
  if (question.gold === null) return false;
  if (matchesGold(chunk, question.gold)) return true;
  if (!question.evidence) return false;
  const text = ` ${foldText(chunk.text)} `;
  return question.evidence.some((phrases) =>
    phrases.every((phrase) => text.includes(` ${foldText(phrase).trim()} `)),
  );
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
  if (gold.row === undefined) return `${gold.documentName} (no place)`;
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
  for (const { id, gold, evidence } of questions) {
    if (gold === null && evidence) problems.push(`questions: "${id}": no gold but has evidence`);
    if (gold && !chunks.some((chunk) => matchesGold(chunk, gold))) {
      problems.push(`questions: "${id}": gold ${formatGoldLocation(gold)} matches no chunk`);
    }
  }
  problems.push(...questions.flatMap((question) => findCategoryProblems(question, chunks)));
  problems.push(...findPairProblems(questions));
  if (problems.length > 0) throw new InputError(problems);
}

/** A row whose shape does not fit its category would be scored as something it does not test. */
function findCategoryProblems(question: EvalQuestionRow, chunks: EvalChunkRow[]): string[] {
  const { id, category, audience, gold, history, expectedFacts } = question;
  const problems: string[] = [];
  const need = (ok: boolean, rule: string) => {
    if (!ok) problems.push(`questions: "${id}": ${rule}`);
  };
  if (category === "clarification" || category === "unanswerable") {
    need(gold === null, `${category} needs a null gold`);
  } else if (category !== undefined) {
    need(gold !== null, `${category} needs a gold`);
  }
  if (category === "multi_turn") need(Boolean(history?.length), "multi_turn needs history");
  if (category === "clarification") need(!history?.length, "clarification must have no history");
  if (category === "spreadsheet") need(gold?.row !== undefined, "spreadsheet needs a gold row");
  if (category === "conflict") {
    need((expectedFacts?.length ?? 0) >= 2, "conflict needs both values in expectedFacts");
  }
  if (audience === "member" && gold) {
    const readable = chunks.some(
      (chunk) => chunk.accessLevel === "member" && matchesGold(chunk, gold),
    );
    need(readable, "a member question needs its gold in a member document");
  }
  return problems;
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
