import { describe, expect, it, vi } from "vitest";
import { ROSTER_TIME_BUDGET_MS } from "../constants/accounts.constants";
import { EmailRateLimitError, EmailTakenError, RosterColumnsError } from "../errors";
import type { Account, NewAccount } from "../interfaces/accounts.interface";
import { readRosterFile } from "./rosterFile";
import { DefaultRosterService } from "./roster.service";

const HEADER = "name,email,role,semester";
const line = (id: string) => `Person ${id},${id}@rmit.edu.vn,member,2026C`;
const file = (...ids: string[]) => [HEADER, ...ids.map(line)].join("\n");

// Accounts are kept in a set, so a second import sees what the first one made.
function setup({
  existing = [] as string[],
  fail = {} as Record<string, Error>,
  now = (): number => 0,
} = {}) {
  const taken = new Set(existing);
  const createAccount = vi.fn(async (_actorId: string, input: NewAccount) => {
    if (fail[input.email]) throw fail[input.email];
    taken.add(input.email);
    return {} as Account;
  });
  const findExisting = async (emails: string[]) =>
    new Set(emails.filter((email) => taken.has(email)));
  return {
    service: new DefaultRosterService({ createAccount }, { findExisting }, now),
    createAccount,
    fail,
  };
}

describe("readRosterFile", () => {
  it("reads columns in any order, quoted commas, a byte order mark and Windows line ends", () => {
    const csv =
      '\uFEFFRole,Email,Semester,Name\r\nEBMB,A@rmit.edu.vn,2026C,"Nguyen, ""An"""\r\n\r\n';
    expect(readRosterFile(csv)).toEqual([
      {
        row: expect.objectContaining({ line: 2, name: 'Nguyen, "An"', role: "ebmb", state: "new" }),
        account: { name: 'Nguyen, "An"', email: "a@rmit.edu.vn", role: "ebmb", semester: "2026C" },
      },
    ]);
  });

  it("says why a line is invalid, and flags an email repeated in another case", () => {
    const rows = readRosterFile(
      [
        HEADER,
        ",a@rmit.edu.vn,member,2026C",
        "B,b@example.com,member,2026C",
        "C,c@rmit.edu.vn,owner,2026C",
        "D,d@rmit.edu.vn,member,2026",
        "E,e@rmit.edu.vn,member,2026C",
        "E,E@rmit.edu.vn,member,2026C",
      ].join("\n"),
    );
    expect(rows?.map(({ row }) => row.reason)).toEqual([
      "The name is missing or too long.",
      "The email must be an @rmit.edu.vn address.",
      "The role must be member, ebmb or admin.",
      "The semester must look like 2026C.",
      null,
      "This email is on an earlier line.",
    ]);
  });

  it("answers null when a column is missing", () => {
    expect(readRosterFile("name,email,role\nA,a@rmit.edu.vn,member")).toBeNull();
  });
});

describe("DefaultRosterService (#497)", () => {
  it("previews new and existing lines and creates nothing", async () => {
    const { service, createAccount } = setup({ existing: ["b@rmit.edu.vn"] });
    const rows = await service.preview(file("a", "b"));
    expect(rows.map((row) => row.state)).toEqual(["new", "existing"]);
    expect(createAccount).not.toHaveBeenCalled();
  });

  it("creates each new line once, as the acting Admin, also when the file is sent twice", async () => {
    const { service, createAccount } = setup();
    expect(await service.save("admin-1", file("a", "b"))).toEqual({
      created: 2,
      existing: 0,
      invalid: [],
    });
    expect(createAccount).toHaveBeenNthCalledWith(1, "admin-1", {
      name: "Person a",
      email: "a@rmit.edu.vn",
      role: "member",
      semester: "2026C",
    });
    expect(await service.save("admin-1", file("a", "b"))).toMatchObject({
      created: 0,
      existing: 2,
    });
    expect(createAccount).toHaveBeenCalledTimes(2);
  });

  it("counts an account made by someone else in the meantime as existing", async () => {
    const { service } = setup({ fail: { "a@rmit.edu.vn": new EmailTakenError() } });
    expect(await service.save("admin-1", file("a", "b"))).toEqual({
      created: 1,
      existing: 1,
      invalid: [],
    });
  });

  it.each([
    ["no more emails may be sent", new EmailRateLimitError(), "No more invitation emails"],
    ["something else fails", new Error("auth down"), "Something went wrong"],
  ])("stops when %s, lists the lines left, and continues later", async (_why, error, reason) => {
    const { service, createAccount, fail } = setup({ fail: { "b@rmit.edu.vn": error } });
    const result = await service.save("admin-1", file("a", "b", "c"));
    expect(result.created).toBe(1);
    expect(result.invalid.map((row) => row.line)).toEqual([3, 4]);
    expect(result.invalid.every((row) => row.reason?.startsWith(reason))).toBe(true);
    expect(createAccount).toHaveBeenCalledTimes(2);

    delete fail["b@rmit.edu.vn"];
    expect(await service.save("admin-1", file("a", "b", "c"))).toEqual({
      created: 2,
      existing: 1,
      invalid: [],
    });
  });

  it("stops when time runs out and lists the lines left", async () => {
    // The clock is read once at the start and once before each new line.
    const times = [0, 1, ROSTER_TIME_BUDGET_MS + 1];
    const { service } = setup({ now: () => times.shift() ?? ROSTER_TIME_BUDGET_MS + 1 });
    const result = await service.save("admin-1", file("a", "b", "c"));
    expect(result.created).toBe(1);
    expect(result.invalid.map((row) => row.reason)).toEqual([
      "Not enough time. Import the same file again later to continue.",
      "Not enough time. Import the same file again later to continue.",
    ]);
  });

  it("refuses a file without the four columns", async () => {
    const { service } = setup();
    await expect(service.save("admin-1", "name,email\nA,a@rmit.edu.vn")).rejects.toBeInstanceOf(
      RosterColumnsError,
    );
  });
});
