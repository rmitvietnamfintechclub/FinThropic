import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import { TELEMETRY_SAVE_TIMEOUT_MS } from "../constants/chat.constants";
import type {
  AnswerTelemetry,
  AnswerTelemetryCall,
  TelemetryRepository,
} from "../interfaces/telemetry.interface";

// Writes with the secret key through one function only service_role may run (ADR 0036, ADR 0046).
export class SupabaseTelemetryRepository implements TelemetryRepository {
  constructor(private readonly adminClient: () => SupabaseClient<Database> = createAdminClient) {}

  async save(row: AnswerTelemetry, calls: AnswerTelemetryCall[]): Promise<void> {
    const { error } = await this.adminClient()
      .rpc("save_answer_telemetry", {
        p_row: { ...row },
        p_calls: calls.map((call): Json => ({ ...call })),
      })
      .abortSignal(AbortSignal.timeout(TELEMETRY_SAVE_TIMEOUT_MS));
    if (error) throw new Error(`save_answer_telemetry failed: ${error.code}`);
  }
}
