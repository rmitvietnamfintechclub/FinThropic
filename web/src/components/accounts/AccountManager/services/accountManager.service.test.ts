import { afterEach, describe, expect, it, vi } from "vitest";
import { ContractError } from "@/utils/http";
import { createUser, getOwnAccount, listUsers, updateUser } from "./accountManager.service";

// Contract test of the service: what arrives is parsed, so an unknown field is dropped and a
// wrong type is rejected.

const reply = (body: unknown) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(body)),
  );
afterEach(() => vi.unstubAllGlobals());

const USER = {
  id: "5d1f8e2a-3c4b-4a6d-9e7f-1a2b3c4d5e6f",
  name: "Sample Person",
  email: "sample@example.com",
  role: "member",
  status: "active",
  semester: "2026C",
  lastSignInAt: null,
  createdAt: "2026-09-01T00:00:00.000Z",
};
const CASES = [
  [
    "listUsers",
    () => listUsers({ search: "", role: "", status: "", page: 1 }),
    { items: [USER], page: 1, pageSize: 20, total: 1 },
    { total: "1" },
  ],
  [
    "createUser",
    () => createUser({ name: "A", email: "a@rmit.edu.vn", role: "member", semester: "2026C" }),
    USER,
    { role: "owner" },
  ],
  ["updateUser", () => updateUser(USER.id, { role: "ebmb" }), USER, { status: 1 }],
  [
    "getOwnAccount",
    () => getOwnAccount(),
    { name: "A", email: "a@example.com", role: "admin", avatarUrl: null },
    { email: "not-an-email" },
  ],
] as const;

describe("accounts service", () => {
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
