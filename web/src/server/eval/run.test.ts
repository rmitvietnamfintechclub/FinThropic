import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
});
