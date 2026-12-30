import "server-only";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { AccessLevel } from "@/server/modules/documents";
import type { EvalGold } from "./inputs";
import { passes, scoreAnswerCorrectness, scoreCitations, type MetricInputs } from "./metrics";

/** A question with this tag is judged by a person: its facts alone cannot tell a right reply. */
export const READ_BY_HAND_TAG = "read_by_hand";

export type GroupedQuestion = MetricInputs & {
  gold: EvalGold | null;
  audience?: AccessLevel;
  tags?: string[];
};

export interface GroupScore {
  total: number;
  passed: number;
  failed: number;
  /** Not scored yet: a person has to fill `manualCorrect` first. */
  toRead: number;
}

type Verdict = "passed" | "failed" | "toRead";

function verdictOf(item: GroupedQuestion): Verdict {
  const byHand = item.tags?.includes(READ_BY_HAND_TAG) || item.category === "clarification";
  if (byHand) {
    if (typeof item.manualCorrect !== "boolean") return "toRead";
    return item.manualCorrect ? "passed" : "failed";
  }
  // A cited answer with no expected facts is not yet known to be right.
  const unknown =
    item.answerable && scoreCitations(item).correct && scoreAnswerCorrectness(item) === null;
  if (unknown) return "toRead";
  return passes(item) ? "passed" : "failed";
}

function groupsOf(item: GroupedQuestion): string[] {
  const type = item.gold?.documentName.split(".").at(-1)?.trim().toLowerCase() ?? "no document";
  return [
    "all",
    ...(item.tags ?? []).map((tag) => `tag: ${tag}`),
    `category: ${item.category ?? "none"}`,
    `audience: ${item.audience ?? "ebmb"}`,
    `language: ${item.language ?? "unknown"}`,
    `document type: ${type}`,
  ];
}

export function scoreGroups(items: readonly GroupedQuestion[]): Record<string, GroupScore> {
  const scores: Record<string, GroupScore> = {};
  for (const item of items) {
    const verdict = verdictOf(item);
    for (const group of new Set(groupsOf(item))) {
      const score = (scores[group] ??= { total: 0, passed: 0, failed: 0, toRead: 0 });
      score.total += 1;
      score[verdict] += 1;
    }
  }
  return Object.fromEntries(Object.entries(scores).sort(([a], [b]) => a.localeCompare(b)));
}

export function formatGroupReport(items: readonly GroupedQuestion[]): string {
  const rows = Object.entries(scoreGroups(items)).map(
    ([group, { total, passed, failed, toRead }]) =>
      `| ${group} | ${total} | ${passed} | ${failed} | ${toRead} |`,
  );
  return [
    "| Group | Questions | Passed | Failed | To read |",
    "|---|---|---|---|---|",
    ...rows,
  ].join("\n");
}

if (import.meta.main) {
  const path = process.argv[2];
  if (!path) throw new Error("usage: bun run eval:groups <result.json>");
  const { questions } = JSON.parse(readFileSync(resolve(path), "utf8")) as {
    questions: GroupedQuestion[];
  };
  process.stdout.write(`${formatGroupReport(questions)}\n`);
}
