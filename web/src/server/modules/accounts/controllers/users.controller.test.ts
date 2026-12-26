import { describe, expect, it } from "vitest";
import type { Session } from "@/server/modules/auth";
import {
  AccountNotFoundError,
  EmailRateLimitError,
  EmailTakenError,
  NotAdminError,
  NotInvitableError,
  OwnAccountError,
} from "../errors";
import type { Account, NewAccount } from "../interfaces/accounts.interface";
import { createUsersController } from "./users.controller";

const admin: Session = { userId: "admin-1", role: "admin", accessToken: "tok" };
const context = { requestId: "r1", session: admin };

const account: Account = {
  id: "0b7c1a52-9a3e-4f43-8d0e-6f1d2c3b4a51",
  name: "Nguyen Van An",
  email: "s3999001@rmit.edu.vn",
  role: "member",
  status: "active",
  semester: "2026C",
  createdAt: "2026-12-02 03:04:05.123456+00",
  lastSignInAt: null,
};

function post(body: unknown) {
  return new Request("http://localhost/api/users", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

// A fake service that records what it was asked and answers with the account, or throws.
function controller(
  answer: () => Promise<Account> = async () => account,
  resendAnswer: () => Promise<void> = async () => {},
) {
  const calls: { actorId: string; input: NewAccount }[] = [];
  const deactivations: { actorId: string; userId: string }[] = [];
  const reactivations: { actorId: string; userId: string }[] = [];
  const roleChanges: { actorId: string; userId: string; role: string }[] = [];
  const resends: { actorId: string; userId: string }[] = [];
  const handler = createUsersController({
    async createAccount(actorId, input) {
      calls.push({ actorId, input });
      return answer();
    },
    async deactivateAccount(actorId, userId) {
      deactivations.push({ actorId, userId });
      return answer();
    },
    async reactivateAccount(actorId, userId) {
      reactivations.push({ actorId, userId });
      return answer();
    },
    async changeRole(actorId, userId, role) {
      roleChanges.push({ actorId, userId, role });
      return answer();
    },
    async resendInvitation(actorId, userId) {
      resends.push({ actorId, userId });
      return resendAnswer();
    },
  });
  return {
    create: handler.create,
    update: handler.update,
    resendInvitation: handler.resendInvitation,
    calls,
    deactivations,
    reactivations,
    roleChanges,
    resends,
  };
}

function patch(id: string, body: unknown) {
  return new Request(`http://localhost/api/users/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const body = {
  name: " Nguyen Van An ",
  email: "S3999001@rmit.edu.vn",
  role: "member",
  semester: "2026c",
};

describe("users controller: create", () => {
  it("answers 201 with the account, its dates in ISO 8601 UTC, and its Location", async () => {
    const { create } = controller();
    const response = await create(post(body), context);
    expect(response.status).toBe(201);
    expect(response.headers.get("location")).toBe(`/api/users/${account.id}`);
    await expect(response.json()).resolves.toEqual({
      id: account.id,
      name: "Nguyen Van An",
      email: "s3999001@rmit.edu.vn",
      role: "member",
      status: "active",
      semester: "2026C",
      lastSignInAt: null,
      createdAt: "2026-12-02T03:04:05.123Z",
    });
  });

  it("passes the cleaned input and the Admin from the session, never one from the body", async () => {
    const { create, calls } = controller();
    await create(post({ ...body, actorId: "someone-else", status: "deactivated" }), context);
    expect(calls).toEqual([
      {
        actorId: "admin-1",
        input: {
          name: "Nguyen Van An",
          email: "s3999001@rmit.edu.vn",
          role: "member",
          semester: "2026C",
        },
      },
    ]);
  });

  it("answers 409 conflict with the request id when the email exists", async () => {
    const { create } = controller(async () => {
      throw new EmailTakenError();
    });
    const response = await create(post(body), context);
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: "conflict", requestId: "r1" });
  });

  it.each([
    ["not JSON", "{name:"],
    ["no email", { name: "An", role: "member" }],
    ["an unknown role", { ...body, role: "owner" }],
    ["a bad semester", { ...body, semester: "Fall 2026" }],
    ["no semester", { name: body.name, email: body.email, role: body.role }],
    ["an email outside rmit.edu.vn", { ...body, email: "an@gmail.com" }],
  ])(
    "throws a ZodError (400 in the route) for %s, and never calls the service",
    async (_what, bad) => {
      const { create, calls } = controller();
      await expect(create(post(bad), context)).rejects.toMatchObject({ name: "ZodError" });
      expect(calls).toEqual([]);
    },
  );

  it("lets any other error through, so withErrorHandler answers 500", async () => {
    const { create } = controller(async () => {
      throw new Error("auth down");
    });
    await expect(create(post(body), context)).rejects.toThrow("auth down");
  });
});

describe("users controller: deactivate", () => {
  const deactivated: Account = { ...account, status: "deactivated" };
  const answer = async () => deactivated;

  it("answers 200 with the account, now deactivated", async () => {
    const { update } = controller(answer);
    const response = await update(patch(account.id, { status: "deactivated" }), context);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      id: account.id,
      status: "deactivated",
      createdAt: "2026-12-02T03:04:05.123Z",
    });
  });

  it("passes the id from the path and the Admin from the session, never one from the body", async () => {
    const { update, deactivations } = controller(answer);
    await update(
      patch(account.id, { status: "deactivated", actorId: "someone-else", id: "other" }),
      context,
    );
    expect(deactivations).toEqual([{ actorId: "admin-1", userId: account.id }]);
  });

  it.each([
    ["not found", new AccountNotFoundError(), 404, "not_found"],
    ["the Admin's own account", new OwnAccountError(), 409, "conflict"],
    ["an actor no longer an Admin", new NotAdminError(), 403, "forbidden"],
  ] as const)("answers %s with %i %s", async (_what, error, status, code) => {
    const { update } = controller(async () => {
      throw error;
    });
    const response = await update(patch(account.id, { status: "deactivated" }), context);
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ error: code, requestId: "r1" });
  });

  it.each([
    ["an id that is not a uuid", "not-a-uuid", { status: "deactivated" }],
    ["bad percent-encoding in the id", "%E0%A4%A", { status: "deactivated" }],
    ["a body that is not JSON", account.id, "{status:"],
    ["no body", account.id, ""],
    ["a role and a status together", account.id, { role: "ebmb", status: "deactivated" }],
    ["a role that does not exist", account.id, { role: "owner" }],
  ])(
    "throws a ZodError (400 in the route) for %s, and never calls the service",
    async (_what, id, bad) => {
      const { update, deactivations, roleChanges } = controller(answer);
      await expect(update(patch(id, bad), context)).rejects.toMatchObject({ name: "ZodError" });
      expect(deactivations).toEqual([]);
      expect(roleChanges).toEqual([]);
    },
  );

  it("lets any other error through, so withErrorHandler answers 500", async () => {
    const { update } = controller(async () => {
      throw new Error("database down");
    });
    await expect(update(patch(account.id, { status: "deactivated" }), context)).rejects.toThrow(
      "database down",
    );
  });
});

describe("users controller: reactivate (#237)", () => {
  it("passes the id from the path and the Admin of the session, and answers 200 with the account", async () => {
    const { update, reactivations, deactivations } = controller();
    const response = await update(
      patch(account.id, { status: "active", actorId: "someone-else" }),
      context,
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ id: account.id, status: "active" });
    expect(reactivations).toEqual([{ actorId: "admin-1", userId: account.id }]);
    expect(deactivations).toEqual([]);
  });

  it.each([
    [404, "not_found", new AccountNotFoundError()],
    [409, "conflict", new OwnAccountError()],
  ])("answers %i %s", async (status, code, error) => {
    const { update } = controller(async () => {
      throw error;
    });
    const response = await update(patch(account.id, { status: "active" }), context);
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ error: code, requestId: "r1" });
  });
});

describe("users controller: change role (#496)", () => {
  const changed = async (): Promise<Account> => ({ ...account, role: "ebmb" });

  it("passes the person, the role and the Admin of the session, and answers with the account", async () => {
    const { update, roleChanges, deactivations } = controller(changed);
    const response = await update(
      patch(account.id, { role: "ebmb", actorId: "someone-else" }),
      context,
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ id: account.id, role: "ebmb" });
    expect(roleChanges).toEqual([{ actorId: "admin-1", userId: account.id, role: "ebmb" }]);
    expect(deactivations).toEqual([]);
  });

  it("answers 409 for the Admin's own account", async () => {
    const { update } = controller(async () => {
      throw new OwnAccountError();
    });
    expect((await update(patch(account.id, { role: "member" }), context)).status).toBe(409);
  });
});

describe("users controller: resend invitation (#236)", () => {
  const resend = (id: string, body?: string) =>
    new Request(`http://localhost/api/users/${id}/invitation`, { method: "POST", body });

  it("answers 204 with no body once the email is sent", async () => {
    const { resendInvitation } = controller();
    const response = await resendInvitation(resend(account.id), context);
    expect(response.status).toBe(204);
    await expect(response.text()).resolves.toBe("");
  });

  it("passes the id from the path and the Admin from the session, and ignores any body", async () => {
    const { resendInvitation, resends } = controller();
    await resendInvitation(resend(account.id, '{"actorId":"someone-else"}'), context);
    expect(resends).toEqual([{ actorId: "admin-1", userId: account.id }]);
  });

  it.each([
    ["not found", new AccountNotFoundError(), 404, "not_found"],
    [
      "an account that accepted already or is deactivated",
      new NotInvitableError(),
      409,
      "conflict",
    ],
  ] as const)("answers %s with %i %s", async (_what, error, status, code) => {
    const { resendInvitation } = controller(undefined, async () => {
      throw error;
    });
    const response = await resendInvitation(resend(account.id), context);
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ error: code, requestId: "r1" });
  });

  it("answers 429 rate_limited with Retry-After when Auth sends no more emails for now", async () => {
    const { resendInvitation } = controller(undefined, async () => {
      throw new EmailRateLimitError();
    });
    const response = await resendInvitation(resend(account.id), context);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("3600");
    await expect(response.json()).resolves.toEqual({ error: "rate_limited", requestId: "r1" });
  });

  it.each([
    ["an id that is not a uuid", "not-a-uuid"],
    ["bad percent-encoding in the id", "%E0%A4%A"],
  ])("throws a ZodError (400 in the route) for %s, and never calls the service", async (_w, id) => {
    const { resendInvitation, resends } = controller();
    await expect(resendInvitation(resend(id), context)).rejects.toMatchObject({ name: "ZodError" });
    expect(resends).toEqual([]);
  });

  it("lets any other error through, so withErrorHandler answers 500", async () => {
    const { resendInvitation } = controller(undefined, async () => {
      throw new Error("smtp down");
    });
    await expect(resendInvitation(resend(account.id), context)).rejects.toThrow("smtp down");
  });
});
