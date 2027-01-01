import { describe, expect, it } from "vitest";
import { aiSpendDtoSchema } from "@/contracts/admin.dto";
import type { AuthedContext } from "@/server/middlewares/withAuth";
import { createSpendController } from "./spend.controller";

const context = {
  requestId: "req-1",
  session: { userId: "admin-1", role: "admin", accessToken: "tok" },
} as AuthedContext;

const SPEND = {
  monthUsd: 15,
  totalUsd: 21,
  budgetUsd: 30,
  usedPercent: 70,
  warning: true,
  monthStart: "2026-11-30T17:00:00.000Z",
};

describe("GET /api/admin/ai-spend controller", () => {
  it("answers the figures in the contract's shape, never cached", async () => {
    const response = await createSpendController({ current: async () => SPEND }).show(
      new Request("http://localhost/api/admin/ai-spend"),
      context,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body: unknown = await response.json();
    expect(aiSpendDtoSchema.parse(body)).toEqual(SPEND);
  });
});
