import "server-only";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { AccessLevel } from "@/server/modules/documents";
import type { EvalGold } from "./inputs";
import { verdictOf, type MetricInputs } from "./metrics";

export type GroupedQuestion = MetricInputs & {
  gold: EvalGold | null;
  audience?: AccessLevel;
};

export interface GroupScore {
  total: number;
  passed: number;
  failed: number;
  /** Not scored yet: a person has to fill `manualCorrect` first. */
  toRead: number;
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
