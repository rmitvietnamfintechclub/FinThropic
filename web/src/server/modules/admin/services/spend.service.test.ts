import { describe, expect, it } from "vitest";
import type { SpendRepository } from "../interfaces/admin.interface";
import { DefaultSpendService, monthStartInVietnam } from "./spend.service";

const NOW = new Date("2026-12-31T08:00:00Z");

function service(totals: { monthUsd: number; totalUsd: number }, now = NOW) {
  const starts: string[] = [];
  const repository: SpendRepository = {
    totals: async (monthStart) => {
      starts.push(monthStart);
      return totals;
    },
  };
  return { service: new DefaultSpendService(repository, () => now), starts };
}

describe("monthStartInVietnam", () => {
  it.each([
    ["2026-12-31T08:00:00Z", "2026-11-30T17:00:00.000Z"],
    // 00:30 on 1 January in Vietnam is still 31 December in UTC.
    ["2026-12-31T17:30:00Z", "2026-12-31T17:00:00.000Z"],
    // 06:59 on 1 December in Vietnam.
    ["2026-11-30T23:59:00Z", "2026-11-30T17:00:00.000Z"],
    ["2026-11-30T16:59:59Z", "2026-10-31T17:00:00.000Z"],
  ])("now %s: the month started at %s", (now, start) => {
    expect(monthStartInVietnam(new Date(now))).toBe(start);
  });
});

describe("DefaultSpendService", () => {
  it("TC3: USD 21 of 30 is 70% and shows the warning", async () => {
    const { service: spend, starts } = service({ monthUsd: 15, totalUsd: 21 });
    await expect(spend.current()).resolves.toEqual({
      monthUsd: 15,
      totalUsd: 21,
      budgetUsd: 30,
      usedPercent: 70,
      warning: true,
      monthStart: "2026-11-30T17:00:00.000Z",
    });
    expect(starts).toEqual(["2026-11-30T17:00:00.000Z"]);
  });

  it("shows no warning just under 70%", async () => {
    const { service: spend } = service({ monthUsd: 1, totalUsd: 20.999999 });
    await expect(spend.current()).resolves.toMatchObject({ usedPercent: 70, warning: false });
  });

  it("starts at 0 with nothing spent", async () => {
    const { service: spend } = service({ monthUsd: 0, totalUsd: 0 });
    await expect(spend.current()).resolves.toMatchObject({ usedPercent: 0, warning: false });
  });

  it("keeps counting past the budget", async () => {
    const { service: spend } = service({ monthUsd: 4, totalUsd: 31.5 });
    await expect(spend.current()).resolves.toMatchObject({ usedPercent: 105, warning: true });
  });
});
