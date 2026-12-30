import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { Database } from "@/server/config/database.types";
import type { AnswerTelemetry } from "../interfaces/telemetry.interface";
import { SupabaseTelemetryRepository } from "./telemetry.repository";

const ROW = { request_id: "req-1" } as AnswerTelemetry;

function repositoryAnswering(error: { code: string; message: string } | null) {
  const abortSignal = vi.fn().mockResolvedValue({ error });
  const rpc = vi.fn().mockReturnValue({ abortSignal });
  const client = { rpc } as unknown as SupabaseClient<Database>;
  return { rpc, abortSignal, repository: new SupabaseTelemetryRepository(() => client) };
}

describe("SupabaseTelemetryRepository", () => {
  it("saves through save_answer_telemetry, with a time limit", async () => {
    const { rpc, abortSignal, repository } = repositoryAnswering(null);
    await repository.save(ROW, []);
    expect(rpc).toHaveBeenCalledWith("save_answer_telemetry", { p_row: ROW, p_calls: [] });
    expect(abortSignal).toHaveBeenCalledWith(expect.any(AbortSignal));
  });

  it("throws the database code only: the message can repeat a refused value", async () => {
    const { repository } = repositoryAnswering({ code: "23514", message: "SECRET" });
    await expect(repository.save(ROW, [])).rejects.toThrow(/^save_answer_telemetry failed: 23514$/);
  });
});
