import { describe, expect, it } from "vitest";
import type { ConsentRepository } from "../interfaces/accounts.interface";
import { DefaultConsentService } from "./consent.service";

// A repository that keeps consent times in a map, as the table would, and records the calls.
function fakeConsents(saved: Record<string, string | null> = { u1: null }) {
  const calls: string[] = [];
  const consents: ConsentRepository = {
    async saveFirst(userId, at) {
      calls.push(`saveFirst ${userId} ${at}`);
      if (!(userId in saved) || saved[userId]) return null;
      saved[userId] = at;
      return at;
    },
    async find(userId) {
      calls.push(`find ${userId}`);
      return saved[userId] ?? null;
    },
  };
  return { consents, calls, saved };
}

const first = new Date("2026-12-09T06:50:35.123Z");
const later = new Date("2026-12-10T01:00:00.000Z");

describe("DefaultConsentService.recordConsent", () => {
  it("saves the time of the first acceptance, in one write", async () => {
    const { consents, calls } = fakeConsents();
    await expect(
      new DefaultConsentService(consents, () => first).recordConsent("u1"),
    ).resolves.toBe(first.toISOString());
    expect(calls).toEqual([`saveFirst u1 ${first.toISOString()}`]);
  });

  it("keeps the first time when the person accepts again", async () => {
    const { consents, saved } = fakeConsents();
    await new DefaultConsentService(consents, () => first).recordConsent("u1");
    await expect(
      new DefaultConsentService(consents, () => later).recordConsent("u1"),
    ).resolves.toBe(first.toISOString());
    expect(saved.u1).toBe(first.toISOString());
  });

  it("fails, rather than inventing a time, when the person has no profile", async () => {
    const { consents } = fakeConsents({});
    await expect(
      new DefaultConsentService(consents, () => first).recordConsent("gone"),
    ).rejects.toThrow("no profile");
  });
});
