import { describe, expect, it } from "vitest";
import { AUDIT_ACTIONS as CONTRACT_ACTION_NAMES, auditQueryDtoSchema } from "@/contracts/audit.dto";
import { AUDIT_ACTION_NAMES_BY_KEY, AUDIT_ACTIONS } from "../constants/audit.constants";
import type {
  AuditEvent,
  AuditListFilter,
  AuditRepository,
  StoredAuditEvent,
} from "../interfaces/audit.interface";
import { DefaultAuditService } from "./audit.service";

// A repository that remembers what it was asked and answers a fixed page.
function fakeRepository(events: StoredAuditEvent[] = [], total = events.length) {
  const inserts: AuditEvent[] = [];
  const filters: AuditListFilter[] = [];
  const repository: AuditRepository = {
    insert: async (event) => {
      inserts.push(event);
    },
    list: async (filter) => {
      filters.push(filter);
      return { events, total };
    },
  };
  return { repository, inserts, filters };
}

/** The query exactly as the route reads it from the URL. */
const query = (params: Record<string, string> = {}) => auditQueryDtoSchema.parse(params);

describe("DefaultAuditService.record", () => {
  it("writes exactly one event per call", async () => {
    const { repository, inserts } = fakeRepository();
    const event = {
      actorId: "admin-1",
      action: "account.create",
      target: "u2",
      metadata: { role: "member" },
    } as const;
    await new DefaultAuditService(repository).record(event);
    expect(inserts).toEqual([event]);
  });
});

describe("DefaultAuditService.list", () => {
  it("reads every event, first page, when no filter is set", async () => {
    const { repository, filters } = fakeRepository();
    await new DefaultAuditService(repository).list(query());
    expect(filters).toEqual([
      { actorName: "", action: null, role: null, since: null, before: null, page: 1, pageSize: 20 },
    ]);
  });

  it("turns the action name the screen sends into the stored key", async () => {
    const { repository, filters } = fakeRepository();
    const service = new DefaultAuditService(repository);
    for (const [key, name] of Object.entries(AUDIT_ACTION_NAMES_BY_KEY)) {
      await service.list(query({ action: name }));
      expect(filters.at(-1)?.action).toBe(key);
    }
  });

  it("looks up an unknown action name as typed, so it finds nothing instead of everything", async () => {
    const { repository, filters } = fakeRepository();
    await new DefaultAuditService(repository).list(query({ action: "rename" }));
    expect(filters[0]?.action).toBe("rename");
  });

  it("passes the role, with system for events that have no actor", async () => {
    const { repository, filters } = fakeRepository();
    const service = new DefaultAuditService(repository);
    await service.list(query({ role: "system" }));
    await service.list(query({ role: "ebmb" }));
    expect(filters.map((filter) => filter.role)).toEqual(["system", "ebmb"]);
  });

  it("trims the name typed in the actor filter", async () => {
    const { repository, filters } = fakeRepository();
    await new DefaultAuditService(repository).list(query({ actor: "  An  " }));
    expect(filters[0]?.actorName).toBe("An");
  });

  it("covers whole days in Vietnam time (UTC+7), the to day included", async () => {
    const { repository, filters } = fakeRepository();
    await new DefaultAuditService(repository).list(query({ from: "2026-12-01", to: "2026-12-31" }));
    expect(filters[0]).toMatchObject({
      since: "2026-11-30T17:00:00.000Z",
      before: "2026-12-31T17:00:00.000Z",
    });
  });

  it("puts an event at 03:00 on 8 Dec in Vietnam under 8 Dec, as the screen shows it", async () => {
    const { repository, filters } = fakeRepository();
    await new DefaultAuditService(repository).list(query({ from: "2026-12-08", to: "2026-12-08" }));
    // Stored as 20:00 UTC on 7 Dec.
    const event = "2026-12-07T20:00:00.000Z";
    const { since, before } = filters[0] ?? {};
    expect(since! <= event && event < before!).toBe(true);
    // 23:59 on 7 Dec in Vietnam is the day before, and 00:00 on 9 Dec the day after.
    expect("2026-12-07T16:59:00.000Z" < since!).toBe(true);
    expect("2026-12-08T17:00:00.000Z" >= before!).toBe(true);
  });

  it("returns the page it was asked for with the repository's total", async () => {
    const event: StoredAuditEvent = {
      id: "e1",
      actor: null,
      actorName: null,
      actorRole: null,
      action: "document.upload",
      target: "a.pdf",
      targetEmail: null,
      metadata: {},
      time: "2026-12-08T01:00:00.000Z",
    };
    const { repository } = fakeRepository([event], 41);
    const page = await new DefaultAuditService(repository).list(
      query({ page: "3", pageSize: "20" }),
    );
    expect(page).toEqual({ events: [event], page: 3, pageSize: 20, total: 41 });
  });
});

describe("audit action keys", () => {
  it("give every action name in the contract to exactly one key", () => {
    const names = AUDIT_ACTIONS.map((key) => AUDIT_ACTION_NAMES_BY_KEY[key]);
    expect(new Set(names).size).toBe(AUDIT_ACTIONS.length);
    expect([...names].sort()).toEqual([...CONTRACT_ACTION_NAMES].sort());
  });
});
