import "server-only";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import type { CallMeter } from "./callMeter";
import type { EvalProgress, EvalQuestionResult } from "./runner";

/**
 * Keeps each finished question on disk, one per line after a line that names the run. A run
 * continues only from a file of the same code, questions, passages and models.
 */
export function openProgress(
  path: string,
  fingerprint: string,
  meter: CallMeter,
  resume: boolean,
): EvalProgress {
  const finished = new Map<string, EvalQuestionResult>();
  if (existsSync(path)) {
    if (!resume)
      throw new Error(`An unfinished run exists: ${path}. Pass --resume to continue it.`);
    const [first, ...rows] = readFileSync(path, "utf8").split("\n").filter(Boolean);
    if ((JSON.parse(first) as { fingerprint: string }).fingerprint !== fingerprint) {
      throw new Error(`${path} belongs to a run with other code, inputs or models`);
    }
    for (const row of rows) {
      const result = JSON.parse(row) as EvalQuestionResult;
      finished.set(result.id, result);
    }
  } else {
    writeFileSync(path, `${JSON.stringify({ fingerprint })}\n`);
  }
  return {
    finished,
    begin(id) {
      meter.questionId = id;
    },
    save(result) {
      appendFileSync(path, `${JSON.stringify(result)}\n`);
    },
    stopReason: () => meter.stopReason,
  };
}
