import { describe, expect, it } from "vitest";
import type { AuditEvent, AuditService } from "@/server/modules/audit";
import { EmailTakenError } from "../errors";
import type {
  AuthUserRepository,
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

type Step = "create" | "insert" | "invite" | "audit" | "remove";

// Fakes that record every step in order; `fail` makes one step throw.
function service(fail: Partial<Record<Step, Error>> = {}) {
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
  };
  const profiles: ProfileWriter = {
    async insert(userId) {
      step("insert", userId);
      return stored;
    },
  };
  const audit: AuditService = {
    async record(event) {
      step("audit", event.action);
      audits.push(event);
    },
  };
  return { accounts: new DefaultAccountsService(authUsers, profiles, audit), steps, audits };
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
    const { accounts, steps } = service({ create: taken });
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
      const { accounts, steps } = service({ [failing]: boom });
      await expect(accounts.createAccount("admin-1", input)).rejects.toBe(boom);
      expect(steps.map((s) => s.split(" ")[0])).toEqual(expected);
      expect(steps.at(-1)).toBe("remove u2");
    },
  );

  it("still rethrows the first error when the undo itself fails", async () => {
    const boom = new Error("insert failed");
    const { accounts } = service({ insert: boom, remove: new Error("delete failed") });
    await expect(accounts.createAccount("admin-1", input)).rejects.toBe(boom);
  });
});
