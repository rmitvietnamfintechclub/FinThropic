import { afterEach, describe, expect, it, vi } from "vitest";
import { ContractError } from "@/utils/http";
import { previewRoster, saveRoster } from "./rosterImport.service";

// Contract test of the service: what arrives is parsed, so an unknown field is dropped and a
// wrong type is rejected.

const reply = (body: unknown) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(body)),
  );
afterEach(() => vi.unstubAllGlobals());

const CASES = [
  ["previewRoster", () => previewRoster("name,email,role"), { rows: [] }, { rows: "none" }],
  [
    "saveRoster",
    () => saveRoster("name,email,role"),
    { created: 1, existing: 0, invalid: [] },
    { created: -1 },
  ],
] as const;

describe("roster service", () => {
  it.each(CASES)(
    "%s drops an unknown field and rejects a wrong type",
    async (_name, call, good, bad) => {
      reply({ ...good, secret: "never kept" });
      await expect(call()).resolves.not.toHaveProperty("secret");
      reply({ ...good, ...bad });
      await expect(call()).rejects.toBeInstanceOf(ContractError);
    },
  );
});
