import "server-only";
import { z } from "zod";
import {
  type AiEmbeddingModelId,
  type AiModelId,
  CHAT_REASONING_EFFORTS,
  DEFAULT_CHAT_MODEL,
  DEFAULT_EMBEDDING_MODEL,
  DEFAULT_RERANK_MODEL,
  DEFAULT_REWRITE_MODEL,
  parseAiEmbeddingModelId,
  parseAiModelId,
} from "@/server/ai/constants/gateway.constants";

// One place that knows which environment variables the app needs.
// A missing or empty variable stops the app and names the variable (PBI-001, AC3).

/** Treats "" as undefined so empty placeholders in .env.example do not break start-up when optional vars are unset. */
const optionalString = <T extends z.ZodType>(inner: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), inner.optional());

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || /\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.length > 0;
  } catch {
    return false;
  }
}

/** "provider:model" with a chat provider the AI gateway registers, so a typo fails at start-up, not on the first question. */
const chatModelId = z.custom<AiModelId>((value) => parseAiModelId(value) !== undefined);

/** The variables that may name an openai-compatible model. */
const CHAT_MODEL_VARIABLES = [
  "AI_CHAT_MODEL",
  "AI_CHAT_FALLBACK_MODEL",
  "AI_REWRITE_MODEL",
  "AI_RERANK_MODEL",
] as const;

const schema = z
  .object({
    NEXT_PUBLIC_SUPABASE_URL: z.url(),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
    SUPABASE_SECRET_KEY: z.string().min(1),
    GEMINI_API_KEY: z.string().min(1),
    AI_EMBEDDING_MODEL: z
      .custom<AiEmbeddingModelId>((value) => parseAiEmbeddingModelId(value) !== undefined)
      .default(DEFAULT_EMBEDDING_MODEL),
    AI_CHAT_MODEL: chatModelId.default(DEFAULT_CHAT_MODEL),
    AI_CHAT_FALLBACK_MODEL: optionalString(chatModelId),
    // The two short steps before the answer (ADR 0044). Empty means the default.
    AI_REWRITE_MODEL: optionalString(chatModelId).transform((id) => id ?? DEFAULT_REWRITE_MODEL),
    AI_RERANK_MODEL: optionalString(chatModelId).transform((id) => id ?? DEFAULT_RERANK_MODEL),
    // Sent with the answer on an openai-compatible model only. Unset: the provider's own default.
    AI_CHAT_REASONING_EFFORT: optionalString(z.enum(CHAT_REASONING_EFFORTS)),
    OPENAI_COMPATIBLE_BASE_URL: optionalString(z.custom<string>(isHttpsUrl)),
    OPENAI_COMPATIBLE_API_KEY: optionalString(
      z
        .string()
        .min(1)
        .refine((value) => !/\s/.test(value)),
    ),
    OPUS_MT_URL: optionalString(z.custom<string>(isHttpsUrl)),
    OPUS_MT_TOKEN: optionalString(z.string().min(1)),
    // Starts the ingest worker right after an upload (ADR 0042). Optional: its schedule finds the files.
    INGEST_DISPATCH_TOKEN: optionalString(z.string().min(1)),
    CHAT_BILINGUAL_SEARCH: z
      .enum(["true", "false"])
      .default("true")
      .transform((v) => v === "true"),
    // Feature flag for POST /api/chat while it has no sign-in (PBI-004.5 until PBI-017 and PBI-018).
    // Off unless set to "true", so production stays closed by default. Anything else fails at start-up.
    CHAT_API_ENABLED: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    // Saves numbers about each answer, never its text (ADR 0046). Off unless set to "true".
    CHAT_TELEMETRY_ENABLED: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    /** The deployed commit, set by Vercel. Names the pipeline version in the telemetry. */
    VERCEL_GIT_COMMIT_SHA: z.string().optional(),
    // TEMPORARY mock sign-in for testing the screens until the real routes exist (#107, #108).
    // Only works outside production (see server/mock/config.ts). Accounts are a JSON array of
    // {email, password, role}; keep them in .env.local, never in the repository.
    MOCK_AUTH_ENABLED: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    MOCK_AUTH_ACCOUNTS: z.string().default(""),
    // With the mock on: "false" sends questions to the real POST /api/chat (it needs the database,
    // the AI key and CHAT_API_ENABLED=true) while sign-in and the other screens stay mocked.
    MOCK_CHAT_ENABLED: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true"),
    /** Set by Next.js: "development", "production" or "test". */
    NODE_ENV: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (Boolean(env.OPUS_MT_URL) !== Boolean(env.OPUS_MT_TOKEN)) {
      ctx.addIssue({
        code: "custom",
        path: ["OPUS_MT_URL"],
        message: "Provide both OPUS_MT_URL and OPUS_MT_TOKEN",
      });
    }
    const compatVariable = CHAT_MODEL_VARIABLES.find(
      (name) => parseAiModelId(env[name])?.provider === "openai-compatible",
    );
    if (!compatVariable) return;
    const message = `Required when ${compatVariable} uses openai-compatible`;
    if (!env.OPENAI_COMPATIBLE_BASE_URL) {
      ctx.addIssue({
        code: "custom",
        path: ["OPENAI_COMPATIBLE_BASE_URL"],
        message,
      });
    }
    if (!env.OPENAI_COMPATIBLE_API_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["OPENAI_COMPATIBLE_API_KEY"],
        message,
      });
    }
  });

export type Env = z.infer<typeof schema>;

export function readEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((issue) => String(issue.path[0])))];
    throw new Error(`Missing or invalid environment variable: ${names.join(", ")}`);
  }
  return result.data;
}

let cached: Env | undefined;
export function getEnv(): Env {
  cached ??= readEnv();
  return cached;
}
