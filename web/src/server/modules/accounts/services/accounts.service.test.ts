import { describe, expect, it } from "vitest";
import type { AuditEvent, AuditService } from "@/server/modules/audit";
import {
  AccountNotFoundError,
  EmailTakenError,
  NotAdminError,
  NotInvitableError,
  OwnAccountError,
} from "../errors";
import type {
  AccountReader,
  AuthUserRepository,
  ChangeRoleOutcome,
  DeactivateOutcome,
  NewAccount,
  ProfileWriter,
  StoredAccount,
} from "../interfaces/accounts.interface";
import { DefaultAccountsService } from "./accounts.service";

const input: NewAccount = {
  name: "Nguyen Van An",
  email: "s3999001@rmit.edu.vn",
  role: "member",
  semester: "2026C",
};

const stored: StoredAccount = {
  id: "u2",
  name: input.name,
  email: input.email,
  role: "member",
  status: "active",
  semester: "2026C",
  createdAt: "2026-12-02T03:04:05.000Z",
};

type Step =
  | "create"
  | "insert"
  | "invite"
  | "audit"
  | "remove"
  | "read"
  | "lastSignIn"
  | "accepted"
  | "deactivate"
  | "reactivate"
  | "changeRole";

interface Setup {
  /** Makes one step throw. */
  fail?: Partial<Record<Step, Error>>;
  /** What the account read finds; the stored member by default. */
  target?: StoredAccount | null;
  /** What deactivate_account answers; "deactivated" by default. */
  outcome?: DeactivateOutcome;
  /** What change_account_role answers; "changed" by default. */
  roleOutcome?: ChangeRoleOutcome;
  /** Whether the person accepted their invitation; false by default. */
  accepted?: boolean;
}

// Fakes that record every step in order.
function service({
  fail = {},
  target = stored,
  outcome = "deactivated",
  roleOutcome = "changed",
  accepted = false,
}: Setup = {}) {
  const steps: string[] = [];
  const audits: AuditEvent[] = [];
  const step = (name: Step, detail: string) => {
    steps.push(`${name} ${detail}`);
    if (fail[name]) throw fail[name];
  };
  const authUsers: AuthUserRepository = {
    async create(email) {
      step("create", email);
      return "u2";
    },
    async sendInvitation(email) {
      step("invite", email);
    },
    async remove(userId) {
      step("remove", userId);
    },
    async lastSignInAt(userId) {
      step("lastSignIn", userId);
      return "2026-12-04T09:00:00.000Z";
    },
    async invitationAccepted(userId) {
      step("accepted", userId);
      return accepted;
    },
  };
  const profiles: ProfileWriter = {
    async insert(userId) {
      step("insert", userId);
      return stored;
    },
    async deactivate(userId, actorId) {
      step("deactivate", `${userId} by ${actorId}`);
      return outcome;
    },
    async reactivate(userId) {
      step("reactivate", userId);
    },
    async changeRole(userId, role, actorId) {
      step("changeRole", `${userId} to ${role} by ${actorId}`);
      return roleOutcome;
    },
  };
  const reader: AccountReader = {
    async findById(userId) {
      step("read", userId);
      return target;
    },
  };
  const audit: AuditService = {
    async record(event) {
      step("audit", event.action);
      audits.push(event);
    },
  };
  return {
    accounts: new DefaultAccountsService(authUsers, profiles, audit, reader),
    steps,
    audits,
  };
}

describe("DefaultAccountsService.createAccount", () => {
  it("creates the auth user, inserts the profile, writes the audit event, then invites", async () => {
    const { accounts, steps } = service();
    await accounts.createAccount("admin-1", input);
    expect(steps).toEqual([
      "create s3999001@rmit.edu.vn",
      "insert u2",
      "audit account.create",
      "invite s3999001@rmit.edu.vn",
    ]);
  });

  it("returns the account, never signed in yet", async () => {
    const { accounts } = service();
    await expect(accounts.createAccount("admin-1", input)).resolves.toEqual({
      ...stored,
      lastSignInAt: null,
    });
  });

  it("records the acting Admin, the new user and the role, and no email", async () => {
    const { accounts, audits } = service();
    await accounts.createAccount("admin-1", input);
    expect(audits).toEqual([
      { actorId: "admin-1", action: "account.create", target: "u2", metadata: { role: "member" } },
    ]);
    expect(JSON.stringify(audits)).not.toContain(input.email);
  });

  it("stops at once when the email is taken: nothing to undo", async () => {
    const taken = new EmailTakenError();
    const { accounts, steps } = service({ fail: { create: taken } });
    await expect(accounts.createAccount("admin-1", input)).rejects.toBe(taken);
    expect(steps).toEqual(["create s3999001@rmit.edu.vn"]);
  });

  it.each([
    ["the profile insert", "insert", ["create", "insert", "remove"]],
    ["the audit event", "audit", ["create", "insert", "audit", "remove"]],
    ["the invitation", "invite", ["create", "insert", "audit", "invite", "remove"]],
  ] as const)(
    "deletes the new user again when %s fails, and rethrows",
    async (_what, failing, expected) => {
      const boom = new Error(`${failing} failed`);
      const { accounts, steps } = service({ fail: { [failing]: boom } });
      await expect(accounts.createAccount("admin-1", input)).rejects.toBe(boom);
      expect(steps.map((s) => s.split(" ")[0])).toEqual(expected);
      expect(steps.at(-1)).toBe("remove u2");
    },
  );

  it("still rethrows the first error when the undo itself fails", async () => {
    const boom = new Error("insert failed");
    const { accounts } = service({ fail: { insert: boom, remove: new Error("delete failed") } });
    await expect(accounts.createAccount("admin-1", input)).rejects.toBe(boom);
  });
});

describe("DefaultAccountsService.deactivateAccount", () => {
  it("reads the account, logs, then deactivates", async () => {
    const { accounts, steps } = service();
    await accounts.deactivateAccount("admin-1", "u2");
    expect(steps).toEqual([
      "read u2",
      "lastSignIn u2",
      "audit account.deactivate",
      "deactivate u2 by admin-1",
    ]);
  });

  it("returns the account as deactivated, with when the person last signed in", async () => {
    const { accounts } = service();
    await expect(accounts.deactivateAccount("admin-1", "u2")).resolves.toEqual({
      ...stored,
      status: "deactivated",
      lastSignInAt: "2026-12-04T09:00:00.000Z",
    });
  });

  it("records the acting Admin, the person and their role, and no email", async () => {
    const { accounts, audits } = service();
    await accounts.deactivateAccount("admin-1", "u2");
    expect(audits).toEqual([
      {
        actorId: "admin-1",
        action: "account.deactivate",
        target: "u2",
        metadata: { role: "member" },
      },
    ]);
    expect(JSON.stringify(audits)).not.toContain(stored.email);
  });

  it("refuses the Admin's own account before reading or logging anything", async () => {
    const { accounts, steps } = service();
    await expect(accounts.deactivateAccount("u2", "u2")).rejects.toBeInstanceOf(OwnAccountError);
    expect(steps).toEqual([]);
  });

  it("answers not found for an unknown id, with no audit row and no change", async () => {
    const { accounts, steps } = service({ target: null });
    await expect(accounts.deactivateAccount("admin-1", "u9")).rejects.toBeInstanceOf(
      AccountNotFoundError,
    );
    expect(steps).toEqual(["read u9", "lastSignIn u9"]);
  });

  it("logs nothing new for an account already deactivated, but still ends its sessions", async () => {
    const { accounts, steps } = service({
      target: { ...stored, status: "deactivated" },
      outcome: "already_deactivated",
    });
    await expect(accounts.deactivateAccount("admin-1", "u2")).resolves.toMatchObject({
      status: "deactivated",
    });
    expect(steps).toEqual(["read u2", "lastSignIn u2", "deactivate u2 by admin-1"]);
  });

  it("changes nothing when a read fails", async () => {
    const boom = new Error("auth down");
    const { accounts, steps } = service({ fail: { lastSignIn: boom } });
    await expect(accounts.deactivateAccount("admin-1", "u2")).rejects.toBe(boom);
    expect(steps.map((s) => s.split(" ")[0])).not.toContain("audit");
    expect(steps.map((s) => s.split(" ")[0])).not.toContain("deactivate");
  });

  it("does not deactivate when the audit write fails", async () => {
    const boom = new Error("audit failed");
    const { accounts, steps } = service({ fail: { audit: boom } });
    await expect(accounts.deactivateAccount("admin-1", "u2")).rejects.toBe(boom);
    expect(steps.map((s) => s.split(" ")[0])).not.toContain("deactivate");
  });

  it.each([
    ["not_admin", NotAdminError],
    ["not_found", AccountNotFoundError],
    ["own_account", OwnAccountError],
  ] as const)("turns the database answer %s into %s", async (outcome, ErrorType) => {
    const { accounts } = service({ outcome });
    await expect(accounts.deactivateAccount("admin-1", "u2")).rejects.toBeInstanceOf(ErrorType);
  });
});

describe("DefaultAccountsService.changeRole (#496)", () => {
  it("logs the old and the new role, then changes it", async () => {
    const { accounts, steps, audits } = service();
    await expect(accounts.changeRole("admin-1", "u2", "ebmb")).resolves.toEqual({
      ...stored,
      role: "ebmb",
      lastSignInAt: "2026-12-04T09:00:00.000Z",
    });
    expect(steps.slice(2)).toEqual([
      "audit account.change_role",
      "changeRole u2 to ebmb by admin-1",
    ]);
    expect(audits).toEqual([
      {
        actorId: "admin-1",
        action: "account.change_role",
        target: "u2",
        metadata: { from: "member", to: "ebmb" },
      },
    ]);
  });

  it("logs and changes nothing when the account has that role already", async () => {
    const { accounts, steps } = service();
    await expect(accounts.changeRole("admin-1", "u2", "member")).resolves.toMatchObject({
      role: "member",
    });
    expect(steps).toEqual(["read u2", "lastSignIn u2"]);
  });

  it("refuses the Admin's own account and an unknown one before logging anything", async () => {
    const own = service();
    await expect(own.accounts.changeRole("u2", "u2", "member")).rejects.toBeInstanceOf(
      OwnAccountError,
    );
    expect(own.steps).toEqual([]);
    const unknown = service({ target: null });
    await expect(unknown.accounts.changeRole("admin-1", "u9", "ebmb")).rejects.toBeInstanceOf(
      AccountNotFoundError,
    );
    expect(unknown.audits).toEqual([]);
  });

  it.each([
    ["not_admin", NotAdminError],
    ["not_found", AccountNotFoundError],
    ["own_account", OwnAccountError],
  ] as const)("turns the database answer %s into %s", async (roleOutcome, ErrorType) => {
    const { accounts } = service({ roleOutcome });
    await expect(accounts.changeRole("admin-1", "u2", "ebmb")).rejects.toBeInstanceOf(ErrorType);
  });
});

describe("DefaultAccountsService.resendInvitation (#236)", () => {
  const kinds = (steps: string[]) => steps.map((s) => s.split(" ")[0]);

  it("reads the account and whether it accepted, logs, then emails the profile's address", async () => {
    const { accounts, steps } = service();
    await accounts.resendInvitation("admin-1", "u2");
    expect(steps).toEqual([
      "read u2",
      "accepted u2",
      "audit account.resend_invitation",
      `invite ${input.email}`,
    ]);
  });

  it("records the acting Admin and the person's user id, and no email", async () => {
    const { accounts, audits } = service();
    await accounts.resendInvitation("admin-1", "u2");
    expect(audits).toEqual([
      { actorId: "admin-1", action: "account.resend_invitation", target: "u2" },
    ]);
    expect(JSON.stringify(audits)).not.toContain(input.email);
  });

  it("answers not found for an unknown id, with no audit row and no email", async () => {
    const { accounts, steps } = service({ target: null });
    await expect(accounts.resendInvitation("admin-1", "u2")).rejects.toBeInstanceOf(
      AccountNotFoundError,
    );
    expect(kinds(steps)).not.toContain("audit");
    expect(kinds(steps)).not.toContain("invite");
  });

  it.each([
    ["has accepted the invitation", { accepted: true }],
    ["is deactivated", { target: { ...stored, status: "deactivated" } }],
  ] as const)("refuses an account that %s, with no audit row and no email", async (_why, setup) => {
    const { accounts, steps } = service(setup);
    await expect(accounts.resendInvitation("admin-1", "u2")).rejects.toBeInstanceOf(
      NotInvitableError,
    );
    expect(kinds(steps)).not.toContain("audit");
    expect(kinds(steps)).not.toContain("invite");
  });

  it("sends nothing when the audit write fails", async () => {
    const boom = new Error("audit failed");
    const { accounts, steps } = service({ fail: { audit: boom } });
    await expect(accounts.resendInvitation("admin-1", "u2")).rejects.toBe(boom);
    expect(kinds(steps)).not.toContain("invite");
  });

  it("passes on a failed send, such as someone accepting a moment ago", async () => {
    const refused = new NotInvitableError();
    const { accounts } = service({ fail: { invite: refused } });
    await expect(accounts.resendInvitation("admin-1", "u2")).rejects.toBe(refused);
  });
});

describe("DefaultAccountsService.reactivateAccount (#237)", () => {
  const deactivated: StoredAccount = { ...stored, status: "deactivated" };

  it("reads first, then writes the audit event, then changes the status, and sends no email", async () => {
    const { accounts, steps, audits } = service({ target: deactivated });
    await expect(accounts.reactivateAccount("admin-1", "u2")).resolves.toEqual({
      ...stored,
      status: "active",
      lastSignInAt: "2026-12-04T09:00:00.000Z",
    });
    expect(steps).toEqual([
      "read u2",
      "lastSignIn u2",
      "audit account.reactivate",
      "reactivate u2",
    ]);
    // The user id and role only: never the name or email.
    expect(audits).toEqual([
      {
        actorId: "admin-1",
        action: "account.reactivate",
        target: "u2",
        metadata: { role: "member" },
      },
    ]);
  });

  it("changes and logs nothing for an account that is already active", async () => {
    const { accounts, steps } = service();
    await expect(accounts.reactivateAccount("admin-1", "u2")).resolves.toMatchObject({
      status: "active",
    });
    expect(steps).toEqual(["read u2", "lastSignIn u2"]);
  });

  it("refuses the Admin's own account before anything else", async () => {
    const { accounts, steps } = service({ target: deactivated });
    await expect(accounts.reactivateAccount("u2", "u2")).rejects.toBeInstanceOf(OwnAccountError);
    expect(steps).toEqual([]);
  });

  it("refuses an unknown id and logs nothing", async () => {
    const { accounts, audits } = service({ target: null });
    await expect(accounts.reactivateAccount("admin-1", "u2")).rejects.toBeInstanceOf(
      AccountNotFoundError,
    );
    expect(audits).toEqual([]);
  });

  it("changes nothing when the audit event cannot be written", async () => {
    const { accounts, steps } = service({
      target: deactivated,
      fail: { audit: new Error("audit down") },
    });
    await expect(accounts.reactivateAccount("admin-1", "u2")).rejects.toThrow("audit down");
    expect(steps).not.toContain("reactivate u2");
  });
});
