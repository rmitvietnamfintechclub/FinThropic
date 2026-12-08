import { afterEach, describe, expect, it, vi } from "vitest";
import { ContractError } from "@/utils/http";
import { listEvents } from "./auditLog.service";

// Contract test of the service: what arrives is parsed, so an unknown field is dropped and a
// wrong type is rejected.

const reply = (body: unknown) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(body)),
  );
afterEach(() => vi.unstubAllGlobals());

const CASES = [
  [
    "listEvents",
    () => listEvents({ actor: "", action: "", role: "", from: "", to: "", page: 1 }),
    {
      items: [
        {
          id: "5d1f8e2a-3c4b-4a6d-9e7f-1a2b3c4d5e6f",
          actor: null,
          action: "upload",
          target: null,
          time: "2026-12-01T00:00:00.000Z",
        },
      ],
      page: 1,
      pageSize: 20,
      total: 1,
    },
    { page: "1" },
  ],
] as const;

describe("audit service", () => {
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
