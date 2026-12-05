import { describe, expect, it } from "vitest";
import type { Role, Session } from "@/server/modules/auth";
import type { RagContext } from "../types";
import { roleToAccessLevel, sessionStep } from "./session.step";

function baseCtx(overrides: Partial<RagContext> = {}): RagContext {
  return {
    question: "What is the club fee?",
    history: [],
    chunks: [],
    citations: [],
    timings: {},
    ...overrides,
  };
}

function sessionOf(role: Role, overrides: Partial<Session> = {}): Session {
  return { userId: "user-1", role, accessToken: "jwt-token", ...overrides };
}

describe("roleToAccessLevel", () => {
  it.each([
    ["member", "member"],
    ["ebmb", "ebmb"],
    ["admin", "ebmb"],
  ] as const)("maps %s role to %s access level", (role, expected) => {
    expect(roleToAccessLevel(role)).toBe(expected);
  });
});

describe("sessionStep", () => {
  it.each([
    ["member", "member"],
    ["ebmb", "ebmb"],
    ["admin", "ebmb"],
  ] as const)("sets accessLevel=%s from a %s session", async (role, expected) => {
    const out = await sessionStep.run(baseCtx({ session: sessionOf(role) }));
    expect(out.accessLevel).toBe(expected);
  });

  it("overwrites any pre-existing accessLevel with the level derived from the session", async () => {
    const out = await sessionStep.run(
      baseCtx({ session: sessionOf("member"), accessLevel: "ebmb" }),
    );
    expect(out.accessLevel).toBe("member");
  });

  it("fails closed when the session is missing", async () => {
    await expect(sessionStep.run(baseCtx())).rejects.toThrow("session");
  });

  it.each([
    ["blank userId", sessionOf("member", { userId: "   " })],
    ["blank accessToken", sessionOf("member", { accessToken: "   " })],
  ])("fails closed when the session has a %s", async (_label, badSession) => {
    await expect(sessionStep.run(baseCtx({ session: badSession }))).rejects.toThrow();
  });
});
