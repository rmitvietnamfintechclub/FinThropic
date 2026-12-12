import { afterEach, describe, expect, it, vi } from "vitest";
import type { PasswordRepository, ResetLinkResult } from "../interfaces/auth.interface";
import { DefaultPasswordService } from "./password.service";

const link = { tokenHash: "hash-1", type: "recovery" } as const;

interface Options {
  sent?: ResetLinkResult | Error;
  /** False: Auth refuses the link. */
  linkValid?: boolean;
  setError?: Error;
  /** True: Auth will not take the password. */
  refused?: boolean;
  endError?: Error;
}

function setup(options: Options = {}) {
  const calls: string[] = [];
  const passwords: PasswordRepository = {
    sendResetLink: async (email) => {
      calls.push(`send ${email}`);
      if (options.sent instanceof Error) throw options.sent;
      return options.sent ?? { kind: "accepted" };
    },
    openLink: async (opened) => {
      calls.push(`open ${opened.type} ${opened.tokenHash}`);
      if (options.linkValid === false) return null;
      return {
        setPassword: async (password) => {
          calls.push(`set ${password}`);
          if (options.setError) throw options.setError;
          return options.refused ? "refused" : "set";
        },
        endAllSessions: async () => {
          calls.push("end all sessions");
          if (options.endError) throw options.endError;
        },
      };
    },
  };
  return { service: new DefaultPasswordService(passwords), calls };
}

afterEach(() => vi.restoreAllMocks());

describe("DefaultPasswordService.requestReset", () => {
  it("asks for a reset link for the email", async () => {
    const { service, calls } = setup();
    await service.requestReset("a@example.com");
    expect(calls).toEqual(["send a@example.com"]);
  });

  it("returns normally when nothing was sent, and logs the reason without the address", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { service } = setup({
      sent: { kind: "not_sent", reason: "429 over_email_send_rate_limit" },
    });
    await expect(service.requestReset("a@example.com")).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
    const line = String(warn.mock.calls[0]?.[0]);
    expect(line).toContain("429 over_email_send_rate_limit");
    expect(line).not.toContain("a@example.com");
  });

  it("fails when Auth cannot be reached", async () => {
    const { service } = setup({ sent: new Error("reset email failed: fetch failed") });
    await expect(service.requestReset("a@example.com")).rejects.toThrow("reset email failed");
  });
});

describe("DefaultPasswordService.setPassword", () => {
  it("sets the password, then ends every session of the account", async () => {
    const { service, calls } = setup();
    await expect(service.setPassword(link, "a new password of 15+")).resolves.toBe("set");
    expect(calls).toEqual([
      "open recovery hash-1",
      "set a new password of 15+",
      "end all sessions",
    ]);
  });

  it("is invalid_link and changes nothing when Auth refuses the link", async () => {
    const { service, calls } = setup({ linkValid: false });
    await expect(service.setPassword(link, "a new password of 15+")).resolves.toBe("invalid_link");
    expect(calls).toEqual(["open recovery hash-1"]);
  });

  it("is password_refused, and ends no sessions, when Auth will not take the password", async () => {
    const { service, calls } = setup({ refused: true });
    await expect(service.setPassword(link, "a new password of 15+")).resolves.toBe(
      "password_refused",
    );
    expect(calls).toEqual(["open recovery hash-1", "set a new password of 15+"]);
  });

  it("fails, and ends no sessions, when the password cannot be set", async () => {
    const { service, calls } = setup({ setError: new Error("password update failed") });
    await expect(service.setPassword(link, "a new password of 15+")).rejects.toThrow(
      "password update failed",
    );
    expect(calls).not.toContain("end all sessions");
  });

  it("is still set when the other sessions cannot be ended, and logs it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { service } = setup({ endError: new Error("sign-out failed: network") });
    await expect(service.setPassword(link, "a new password of 15+")).resolves.toBe("set");
    expect(String(warn.mock.calls[0]?.[0])).toContain("sign-out failed: network");
  });
});
