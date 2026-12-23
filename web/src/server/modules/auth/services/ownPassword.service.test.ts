import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuditService } from "@/server/modules/audit";
import type { OwnPasswordRepository } from "../interfaces/auth.interface";
import { DefaultOwnPasswordService } from "./ownPassword.service";

const cookies = { getAll: () => [], setAll: () => {} };
const passwords = { currentPassword: "old", newPassword: "a new password of 15+" };

function setup(options: { set?: "refused"; endError?: Error; auditError?: Error } = {}) {
  const calls: string[] = [];
  const repository: OwnPasswordRepository = {
    isCurrent: async (_cookies, password) => password === "old",
    set: async (_cookies, password) => {
      calls.push(`set ${password}`);
      return options.set ?? "set";
    },
    endOtherSessions: async () => {
      calls.push("end others");
      if (options.endError) throw options.endError;
    },
  };
  const audit: AuditService = {
    record: async (event) => {
      if (options.auditError) throw options.auditError;
      calls.push(`audit ${JSON.stringify(event)}`);
    },
  };
  return { service: new DefaultOwnPasswordService(repository, audit), calls };
}

const logged = 'audit {"actorId":"u1","action":"account.change_password","target":"u1"}';

afterEach(() => vi.restoreAllMocks());

describe("DefaultOwnPasswordService.change", () => {
  it("logs the change without the password, sets it, then ends the other sessions", async () => {
    const { service, calls } = setup();
    await expect(service.change(cookies, "u1", passwords)).resolves.toBe("changed");
    expect(calls).toEqual([logged, "set a new password of 15+", "end others"]);
  });

  it("changes and logs nothing when the current password is wrong", async () => {
    const { service, calls } = setup();
    const wrong = { ...passwords, currentPassword: "guess" };
    await expect(service.change(cookies, "u1", wrong)).resolves.toBe("wrong_password");
    expect(calls).toEqual([]);
  });

  it("changes nothing when the log cannot be written", async () => {
    const { service, calls } = setup({ auditError: new Error("audit down") });
    await expect(service.change(cookies, "u1", passwords)).rejects.toThrow("audit down");
    expect(calls).toEqual([]);
  });

  it("ends no session when Auth refuses the new password", async () => {
    const { service, calls } = setup({ set: "refused" });
    await expect(service.change(cookies, "u1", passwords)).resolves.toBe("refused");
    expect(calls).not.toContain("end others");
  });

  it("is still changed when the other sessions cannot be ended, and logs it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { service } = setup({ endError: new Error("network") });
    await expect(service.change(cookies, "u1", passwords)).resolves.toBe("changed");
    expect(String(warn.mock.calls[0]?.[0])).toContain("network");
  });
});
