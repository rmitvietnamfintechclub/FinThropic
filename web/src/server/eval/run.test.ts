import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { assertGatewayEvalConfig } from "./run";

const WEB_DIR = resolve(import.meta.dirname, "../../..");

describe("eval CLI config checks", () => {
  it("refuses --mode gateway when AI_CHAT_FALLBACK_MODEL is set", () => {
    expect(() =>
      assertGatewayEvalConfig({ AI_CHAT_FALLBACK_MODEL: "google:gemini-3.5-flash-lite" }),
    ).toThrow("AI_CHAT_FALLBACK_MODEL");
  });

  it("allows --mode gateway when AI_CHAT_FALLBACK_MODEL is unset", () => {
    expect(() => assertGatewayEvalConfig({ AI_CHAT_FALLBACK_MODEL: undefined })).not.toThrow();
    expect(() => assertGatewayEvalConfig({})).not.toThrow();
  });

  it("fails fast on existing --out before loading adapters or validating gateway env", () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-cli-out-"));
    try {
      const existingOut = join(dir, "existing.json");
      writeFileSync(existingOut, "{}");

      const result = spawnSync(
        "bun",
        [
          "--no-env-file",
          "--conditions=react-server",
          "src/server/eval/run.ts",
          "--chunks",
          "src/server/eval/example/chunks.jsonl",
          "--questions",
          "src/server/eval/example/questions.jsonl",
          "--mode",
          "gateway",
          "--out",
          existingOut,
        ],
        {
          cwd: WEB_DIR,
          encoding: "utf8",
          env: {
            PATH: process.env.PATH ?? "",
            HOME: process.env.HOME ?? "",
            NODE_ENV: "test",
          },
        },
      );

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Refusing to overwrite existing result file");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("supports --no-rewrite to disable rewriteFollowUp on follow-up questions", () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-cli-norewrite-"));
    try {
      const questionsPath = join(dir, "followups.jsonl");
      const outPath = join(dir, "out.json");
      writeFileSync(
        questionsPath,
        `${JSON.stringify({
          id: "f-01",
          question: "How much is that fee per semester?",
          history: [{ role: "user", text: "Tell me about club membership fee." }],
          gold: { documentName: "example-handbook.pdf", page: 2 },
        })}\n`,
      );

      const result = spawnSync(
        "bun",
        [
          "--no-env-file",
          "--conditions=react-server",
          "src/server/eval/run.ts",
          "--chunks",
          "src/server/eval/example/chunks.jsonl",
          "--questions",
          questionsPath,
          "--mode",
          "fake",
          "--no-cache",
          "--no-rewrite",
          "--out",
          outPath,
        ],
        {
          cwd: WEB_DIR,
          encoding: "utf8",
          env: {
            PATH: process.env.PATH ?? "",
            HOME: process.env.HOME ?? "",
            NODE_ENV: "test",
          },
        },
      );

      expect(result.status).toBe(0);
      const saved = JSON.parse(readFileSync(outPath, "utf8")) as {
        rewriteEnabled: boolean;
        rewriteStats: { rewrittenCount: number; rewriteModelCalls: number };
        questions: { rewritten: boolean; rewriteModelCalls: number }[];
      };
      expect(saved.rewriteEnabled).toBe(false);
      expect(saved.rewriteStats.rewrittenCount).toBe(0);
      expect(saved.rewriteStats.rewriteModelCalls).toBe(0);
      expect(saved.questions[0]?.rewritten).toBe(false);
      expect(saved.questions[0]?.rewriteModelCalls).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);

  it("supports --judge-support to populate separate judge telemetry without overwriting manual supportedShare", () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-cli-judge-support-"));
    try {
      const outPath = join(dir, "out.json");
      const result = spawnSync(
        "bun",
        [
          "--no-env-file",
          "--conditions=react-server",
          "src/server/eval/run.ts",
          "--chunks",
          "src/server/eval/example/chunks.jsonl",
          "--questions",
          "src/server/eval/example/questions.jsonl",
          "--mode",
          "fake",
          "--no-cache",
          "--judge-support",
          "--out",
          outPath,
        ],
        {
          cwd: WEB_DIR,
          encoding: "utf8",
          env: {
            PATH: process.env.PATH ?? "",
            HOME: process.env.HOME ?? "",
            NODE_ENV: "test",
          },
        },
      );

      expect(result.status).toBe(0);
      expect(result.stdout).toContain("Judge support (auto):");
      expect(result.stdout).toContain("pending review (eval:rescore --support-labels)");
      const saved = JSON.parse(readFileSync(outPath, "utf8")) as {
        metrics: { faithfulness: { supportedShare: number | null; reviewedAnswers: number } };
        questions: { faithfulnessReview?: { supportedSentences: number | null } }[];
        citationSupportJudge?: {
          totalSentences: number;
          supportedShare: number | null;
          costAtFlashLitePricesUsd: number;
        };
      };
      expect(saved.citationSupportJudge).toBeDefined();
      expect(saved.citationSupportJudge?.totalSentences).toBeGreaterThanOrEqual(1);
      expect(saved.citationSupportJudge?.supportedShare).not.toBeNull();
      expect(saved.citationSupportJudge?.costAtFlashLitePricesUsd).toBeGreaterThanOrEqual(0);
      expect(saved.metrics.faithfulness.reviewedAnswers).toBe(0);
      expect(saved.metrics.faithfulness.supportedShare).toBeNull();
      for (const question of saved.questions) {
        expect(question.faithfulnessReview?.supportedSentences ?? null).toBeNull();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);

  it("supports --no-rerank to bypass reranking cleanly (#466)", () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-cli-norerank-"));
    try {
      const outPath = join(dir, "out.json");
      const result = spawnSync(
        "bun",
        [
          "--no-env-file",
          "--conditions=react-server",
          "src/server/eval/run.ts",
          "--chunks",
          "src/server/eval/example/chunks.jsonl",
          "--questions",
          "src/server/eval/example/questions.jsonl",
          "--mode",
          "fake",
          "--no-cache",
          "--no-rerank",
          "--out",
          outPath,
        ],
        {
          cwd: WEB_DIR,
          encoding: "utf8",
          env: {
            PATH: process.env.PATH ?? "",
            HOME: process.env.HOME ?? "",
            NODE_ENV: "test",
          },
        },
      );

      expect(result.status).toBe(0);
      expect(result.stdout).toContain("Rerank             off (0 calls");
      const saved = JSON.parse(readFileSync(outPath, "utf8")) as {
        rerankEnabled: boolean;
        rerankStats: { rerankCalls: number };
      };
      expect(saved.rerankEnabled).toBe(false);
      expect(saved.rerankStats.rerankCalls).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);

  it("logs a run with a budget, and continues it only when asked", () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-cli-budget-"));
    const outPath = join(dir, "out.json");
    const run = (...extra: string[]) =>
      spawnSync(
        "bun",
        [
          "--no-env-file",
          "--conditions=react-server",
          "src/server/eval/run.ts",
          "--chunks",
          "src/server/eval/example/chunks.jsonl",
          "--questions",
          "src/server/eval/example/questions.jsonl",
          "--no-cache",
          "--out",
          outPath,
          ...extra,
        ],
        {
          cwd: WEB_DIR,
          encoding: "utf8",
          env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", NODE_ENV: "test" },
        },
      );
    try {
      expect(run("--max-vnd", "1", "--judge-support").stderr).toContain("cannot run with");
      expect(run("--max-vnd", "much").stderr).toContain("must be an amount");

      // Fake mode makes no call, so a budget of zero is enough.
      expect(run("--max-vnd", "0").status).toBe(0);
      const payload = JSON.parse(readFileSync(outPath, "utf8"));
      expect(payload.cost).toEqual({ maxVnd: 0, spentVnd: 0, byStage: {} });
      expect(payload.inputs.chunksSha256).toMatch(/^[0-9a-f]{64}$/);

      rmSync(outPath);
      expect(run("--max-vnd", "0").stderr).toContain("Pass --resume");
      expect(run("--max-vnd", "5", "--resume").status).toBe(0);
      const resumed = JSON.parse(readFileSync(outPath, "utf8"));
      expect(resumed.questions).toEqual(payload.questions);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
