import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import type { AuditListFilter } from "../interfaces/audit.interface";
import { SupabaseAuditRepository } from "./audit.repository";

// A fake client that records the table and row it was asked to insert.
function fakeClient(error: { message: string } | null = null) {
  const inserts: { table: string; row: unknown }[] = [];
  const client = {
    from: (table: string) => ({
      insert: async (row: unknown) => {
        inserts.push({ table, row });
        return { error };
      },
    }),
  } as unknown as SupabaseClient<Database>;
  return { client: () => client, inserts };
}

const event = {
  actorId: "admin-1",
  action: "account.create",
  target: "u2",
  metadata: { role: "member" },
} as const;

describe("SupabaseAuditRepository.insert", () => {
  it("writes one audit_logs row with the actor, action, target and metadata", async () => {
    const { client, inserts } = fakeClient();
    await new SupabaseAuditRepository(client).insert(event);
    expect(inserts).toEqual([
      {
        table: "audit_logs",
        row: {
          actor: "admin-1",
          action: "account.create",
          target: "u2",
          metadata: { role: "member" },
        },
      },
    ]);
  });

  it("writes empty metadata when none is given", async () => {
    const { client, inserts } = fakeClient();
    await new SupabaseAuditRepository(client).insert({ ...event, metadata: undefined });
    expect(inserts[0]?.row).toMatchObject({ metadata: {} });
  });

  it("keeps a batch upload's file list in metadata", async () => {
    const { client, inserts } = fakeClient();
    const files = ["a.pdf", "b.docx"];
    await new SupabaseAuditRepository(client).insert({
      actorId: "admin-1",
      action: "document.upload",
      target: "2 files",
      metadata: { files },
    });
    expect(inserts[0]?.row).toMatchObject({ target: "2 files", metadata: { files } });
  });

  it("throws when the write fails, so the caller can undo the action", async () => {
    const { client } = fakeClient({ message: "permission denied" });
    await expect(new SupabaseAuditRepository(client).insert(event)).rejects.toThrow(
      "audit_logs insert failed: permission denied",
    );
  });
});

type Answer = {
  data?: unknown[] | null;
  error?: { code?: string; message: string } | null;
  count?: number | null;
};

// A fake query builder: every call is recorded as a step, and awaiting it gives the next answer.
function fakeReader(answers: Answer[]) {
  const queries: { table: string; steps: unknown[][] }[] = [];
  const client = {
    from: (table: string) => {
      const steps: unknown[][] = [];
      const answer = answers[queries.length] ?? {};
      queries.push({ table, steps });
      const builder: Record<string, unknown> = {
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve({ data: null, error: null, count: null, ...answer }).then(
            resolve,
            reject,
          ),
      };
      for (const name of ["select", "ilike", "eq", "is", "gte", "lt", "order", "range"]) {
        builder[name] = (...args: unknown[]) => {
          steps.push([name, ...args]);
          return builder;
        };
      }
      return builder;
    },
  } as unknown as SupabaseClient<Database>;
  return { client: () => client, queries };
}

const COLUMNS = "id, actor, actor_name, actor_role, action, target, target_email, metadata, time";

const noFilter: AuditListFilter = {
  actorName: "",
  action: null,
  role: null,
  since: null,
  before: null,
  page: 1,
  pageSize: 20,
};

const row = {
  id: "e1",
  actor: "admin-1",
  actor_name: "Sample Admin",
  actor_role: "admin",
  action: "account.create",
  target: "u2",
  target_email: "s3999001@rmit.edu.vn",
  metadata: { role: "member" },
  time: "2026-12-08 03:04:05.123456+00",
};

describe("SupabaseAuditRepository.list", () => {
  it("reads the view newest first, one page, with the total", async () => {
    const { client, queries } = fakeReader([{ data: [row], count: 41 }]);
    const result = await new SupabaseAuditRepository(client).list({ ...noFilter, page: 3 });
    expect(queries).toEqual([
      {
        table: "audit_events",
        steps: [
          ["select", COLUMNS, { count: "exact", head: false }],
          ["order", "time", { ascending: false }],
          ["order", "id", { ascending: false }],
          ["range", 40, 59],
        ],
      },
    ]);
    expect(result).toEqual({
      events: [
        {
          id: "e1",
          actor: "admin-1",
          actorName: "Sample Admin",
          actorRole: "admin",
          action: "account.create",
          target: "u2",
          targetEmail: "s3999001@rmit.edu.vn",
          metadata: { role: "member" },
          time: "2026-12-08 03:04:05.123456+00",
        },
      ],
      total: 41,
    });
  });

  it("filters by name, action, role and time before the page is cut", async () => {
    const { client, queries } = fakeReader([{ data: [], count: 0 }]);
    await new SupabaseAuditRepository(client).list({
      ...noFilter,
      actorName: "An",
      action: "account.create",
      role: "member",
      since: "2026-12-01T00:00:00.000Z",
      before: "2026-12-09T00:00:00.000Z",
    });
    expect(queries[0]?.steps.slice(1, 6)).toEqual([
      ["ilike", "actor_name", "%An%"],
      ["eq", "action", "account.create"],
      ["eq", "actor_role", "member"],
      ["gte", "time", "2026-12-01T00:00:00.000Z"],
      ["lt", "time", "2026-12-09T00:00:00.000Z"],
    ]);
  });

  it("finds the system's events as those with no actor", async () => {
    const { client, queries } = fakeReader([{ data: [], count: 0 }]);
    await new SupabaseAuditRepository(client).list({ ...noFilter, role: "system" });
    expect(queries[0]?.steps[1]).toEqual(["is", "actor", null]);
  });

  it("matches the typed name literally: % and _ are not wildcards", async () => {
    const { client, queries } = fakeReader([{ data: [], count: 0 }]);
    await new SupabaseAuditRepository(client).list({ ...noFilter, actorName: "50%_a\\b" });
    expect(queries[0]?.steps[1]).toEqual(["ilike", "actor_name", "%50\\%\\_a\\\\b%"]);
  });

  it("answers an empty page with the real total when the page is past the end", async () => {
    const { client, queries } = fakeReader([
      { error: { code: "PGRST103", message: "Requested range not satisfiable" } },
      { count: 7 },
    ]);
    const result = await new SupabaseAuditRepository(client).list({ ...noFilter, page: 5 });
    expect(result).toEqual({ events: [], total: 7 });
    expect(queries[1]?.steps).toEqual([["select", COLUMNS, { count: "exact", head: true }]]);
  });

  it("throws when the read fails", async () => {
    const { client } = fakeReader([{ error: { message: "permission denied" } }]);
    await expect(new SupabaseAuditRepository(client).list(noFilter)).rejects.toThrow(
      "audit_events read failed: permission denied",
    );
  });
});
