import { describe, expect, it, vi } from "vitest";
import { citationSourceDtoSchema } from "@/contracts/citations.dto";
import { createWithAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import type { Role, Session } from "@/server/modules/auth";
import { CITATION_ALLOWED_ROLES } from "../constants/documents.constants";
import type {
  AccessLevel,
  AccessibleChunk,
  CitationRepository,
  CitationService,
  CitationSource,
} from "../interfaces/documents.interface";
import { DefaultCitationService } from "../services/citation.service";
import { createCitationController } from "./citation.controller";

const CHUNK_ID = "0b7c1a52-9a3e-4f43-8d0e-6f1d2c3b4a51";
const DOC_ID = "11111111-1111-4111-8111-111111111111";

const availablePdf: CitationSource = {
  available: true,
  documentName: "Club handbook.pdf",
  place: { type: "pdf", page: 3 },
  passage: "The membership fee is paid each semester.",
};

function sessionOf(role: Role, accessToken = `${role}-jwt`): Session {
  return { userId: `${role}-id`, role, accessToken };
}

function fakeService(result: CitationSource = availablePdf) {
  return { open: vi.fn<CitationService["open"]>().mockResolvedValue(result) };
}

/** The route as Next.js runs it: withErrorHandler(withAuth(withRole(allowed, controller))). */
function citationRoute(
  service: CitationService,
  session: Session | null,
  allowed: Role[] = CITATION_ALLOWED_ROLES,
) {
  const withAuth = createWithAuth({ getSession: async () => session });
  return withErrorHandler(withAuth(withRole(allowed, createCitationController(service))));
}

function get(pathSegment: string, headers: Record<string, string> = {}) {
  return new Request(`http://localhost/api/citations/${pathSegment}`, {
    method: "GET",
    headers,
  });
}

describe("GET /api/citations/:id", () => {
  it("returns the citation source with Cache-Control: no-store and x-request-id", async () => {
    const service = fakeService();
    const session = sessionOf("member", "jwt-member");
    const response = await citationRoute(
      service,
      session,
    )(get(CHUNK_ID, { "x-request-id": "req-1" }));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toBe("req-1");
    const body = await response.json();
    expect(body).toEqual(availablePdf);
    expect(citationSourceDtoSchema.safeParse(body).success).toBe(true);
    expect(service.open).toHaveBeenCalledWith(CHUNK_ID, session);
  });

  it("returns 200 { available: false } with Cache-Control: no-store when unavailable", async () => {
    const service = fakeService({ available: false });
    const response = await citationRoute(
      service,
      sessionOf("member"),
    )(get(CHUNK_ID, { "x-request-id": "req-2" }));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toBe("req-2");
    const body = await response.json();
    expect(body).toEqual({ available: false });
    expect(Object.keys(body)).toEqual(["available"]);
    expect(citationSourceDtoSchema.safeParse(body).success).toBe(true);
  });

  it("strips unnamed fields from both available and unavailable responses", async () => {
    const leakyAvailable = {
      ...availablePdf,
      accessLevel: "ebmb",
      documentId: DOC_ID,
      place: { type: "pdf" as const, page: 3, internalRowId: 99 },
    } as unknown as CitationSource;
    const availableBody = await (
      await citationRoute(fakeService(leakyAvailable), sessionOf("ebmb"))(get(CHUNK_ID))
    ).json();
    expect(Object.keys(availableBody).sort()).toEqual([
      "available",
      "documentName",
      "passage",
      "place",
    ]);
    expect(Object.keys(availableBody.place).sort()).toEqual(["page", "type"]);

    const leakyUnavailable = {
      available: false,
      documentName: "Secret EBMB Plan.pdf",
      place: { type: "pdf", page: 1 },
      passage: "Confidential text",
    } as unknown as CitationSource;
    const unavailableBody = await (
      await citationRoute(fakeService(leakyUnavailable), sessionOf("member"))(get(CHUNK_ID))
    ).json();
    expect(unavailableBody).toEqual({ available: false });
    expect(Object.keys(unavailableBody)).toEqual(["available"]);
  });

  it.each([
    [
      "docx",
      {
        available: true as const,
        documentName: "Policy.docx",
        place: { type: "docx" as const, section: "3.2 Budget" },
        passage: "Budget approvals require EBMB sign-off.",
      },
    ],
    [
      "xlsx",
      {
        available: true as const,
        documentName: "Budget.xlsx",
        place: { type: "xlsx" as const, sheet: "Events", row: 12 },
        passage: "Venue booking: 10M VND.",
      },
    ],
    [
      "csv",
      {
        available: true as const,
        documentName: "Roster.csv",
        place: { type: "csv" as const, row: 5 },
        passage: "Nguyen Van A, Member.",
      },
    ],
  ])("returns a valid contract body for %s places", async (_type, source) => {
    const response = await citationRoute(fakeService(source), sessionOf("ebmb"))(get(CHUNK_ID));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual(source);
    expect(citationSourceDtoSchema.safeParse(body).success).toBe(true);
  });

  it.each([
    ["a non-uuid string", "not-a-uuid"],
    ["a sql-like segment", "1%20OR%201%3D1"],
    ["an empty segment", ""],
    ["malformed percent-encoding", "%E0%A4%A"],
  ])("refuses %s with 400 invalid_request and never calls the service", async (_name, segment) => {
    const service = fakeService();
    const response = await citationRoute(
      service,
      sessionOf("member"),
    )(get(segment, { "x-request-id": "req-400" }));

    expect(response.status).toBe(400);
    expect(response.headers.get("x-request-id")).toBe("req-400");
    expect(await response.json()).toEqual({ error: "invalid_request", requestId: "req-400" });
    expect(service.open).not.toHaveBeenCalled();
  });

  it("returns 500 without details when the service throws an unexpected error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const service = {
      open: vi.fn<CitationService["open"]>().mockRejectedValue(new Error("db secret leaked")),
    };
    const response = await citationRoute(
      service,
      sessionOf("member"),
    )(get(CHUNK_ID, { "x-request-id": "req-500" }));

    expect(response.status).toBe(500);
    expect(response.headers.get("x-request-id")).toBe("req-500");
    expect(await response.json()).toEqual({ error: "internal_error", requestId: "req-500" });
  });
});

// Permission test (docs/ENDPOINTS.md, #112): who may call GET /api/citations/:id and who may not.
describe("GET /api/citations/:id permissions", () => {
  it("refuses unauthenticated or deactivated callers with 401 and never calls the service", async () => {
    const service = fakeService();
    const response = await citationRoute(
      service,
      null,
    )(get(CHUNK_ID, { "x-request-id": "req-401" }));

    expect(response.status).toBe(401);
    expect(response.headers.get("x-request-id")).toBe("req-401");
    expect(await response.json()).toEqual({ error: "unauthenticated", requestId: "req-401" });
    expect(service.open).not.toHaveBeenCalled();
  });

  it("refuses a role outside the allowed list with 403 and never calls the service", async () => {
    const service = fakeService();
    const unknownRoleSession = {
      userId: "u1",
      role: "guest" as unknown as Role,
      accessToken: "guest-jwt",
    };
    const response = await citationRoute(
      service,
      unknownRoleSession,
    )(get(CHUNK_ID, { "x-request-id": "req-403" }));

    expect(response.status).toBe(403);
    expect(response.headers.get("x-request-id")).toBe("req-403");
    expect(await response.json()).toEqual({ error: "forbidden", requestId: "req-403" });
    expect(service.open).not.toHaveBeenCalled();
  });

  it.each(["member", "ebmb", "admin"] as const)(
    "allows active %s callers through and uses the server session, not request headers",
    async (role) => {
      const service = fakeService();
      const session = sessionOf(role);
      const response = await citationRoute(
        service,
        session,
      )(get(CHUNK_ID, { "x-user-role": "admin", "x-access-level": "ebmb" }));

      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(service.open).toHaveBeenCalledWith(CHUNK_ID, session);
    },
  );
});

// End-to-end AC3 / TC3 over HTTP: controller + DefaultCitationService + RLS-backed repository.
describe("GET /api/citations/:id live access re-check (AC3 / TC3)", () => {
  it("turns a member's old citation into { available: false } with zero leakage after reclassification to ebmb", async () => {
    let documentLevel: AccessLevel = "member";
    const tokenLevel: Record<string, AccessLevel> = {
      "member-jwt": "member",
      "ebmb-jwt": "ebmb",
      "admin-jwt": "ebmb",
    };
    const storedChunk: AccessibleChunk = {
      documentId: "d0000000-0000-4000-8000-000000000001",
      chunkIndex: 0,
      documentName: "EBMB Sponsorship Terms.pdf",
      fileType: "pdf",
      text: "Sponsor tier A commits 50M VND per semester.",
      page: 6,
      section: null,
      sheet: null,
      row: null,
    };
    const repo: CitationRepository = {
      async findAccessibleChunk(accessToken, chunkId) {
        if (chunkId !== CHUNK_ID) return null;
        const level = tokenLevel[accessToken];
        if (!level) return null;
        if (documentLevel === "ebmb" && level !== "ebmb") return null;
        return storedChunk;
      },
      // The neighbours go through the same Row Level Security as the passage (#408, TC2).
      async findPlaceChunks(accessToken) {
        const level = tokenLevel[accessToken];
        if (!level) return [];
        if (documentLevel === "ebmb" && level !== "ebmb") return [];
        return [
          { chunkIndex: 0, text: storedChunk.text },
          { chunkIndex: 1, text: "Tier B commits 20M VND." },
        ];
      },
    };
    const service = new DefaultCitationService(repo);

    // 1. Before reclassification, Member opens the citation.
    const before = await citationRoute(service, sessionOf("member"))(get(CHUNK_ID));
    expect(before.status).toBe(200);
    expect(before.headers.get("cache-control")).toBe("no-store");
    expect(await before.json()).toEqual({
      available: true,
      documentName: "EBMB Sponsorship Terms.pdf",
      place: { type: "pdf", page: 6 },
      passage: "Sponsor tier A commits 50M VND per semester.",
      context: {
        text: "Sponsor tier A commits 50M VND per semester.\nTier B commits 20M VND.",
        passageStart: 0,
        passageEnd: 44,
      },
    });

    // 2. Admin reclassifies the document to ebmb.
    documentLevel = "ebmb";

    // 3. Member opens the same old citation: only { available: false }, no name or passage leaked.
    const memberAfter = await citationRoute(service, sessionOf("member"))(get(CHUNK_ID));
    expect(memberAfter.status).toBe(200);
    expect(memberAfter.headers.get("cache-control")).toBe("no-store");
    const rawBody = await memberAfter.text();
    expect(JSON.parse(rawBody)).toEqual({ available: false });
    expect(rawBody).not.toContain("EBMB Sponsorship Terms");
    expect(rawBody).not.toContain("50M VND");
    expect(rawBody).not.toContain("Tier B"); // no surrounding text either (#408, TC2)

    // 4. EBMB and Admin can still open it.
    const ebmbAfter = await citationRoute(service, sessionOf("ebmb"))(get(CHUNK_ID));
    expect(ebmbAfter.status).toBe(200);
    expect(await ebmbAfter.json()).toMatchObject({
      available: true,
      documentName: "EBMB Sponsorship Terms.pdf",
    });

    const adminAfter = await citationRoute(service, sessionOf("admin"))(get(CHUNK_ID));
    expect(adminAfter.status).toBe(200);
    expect(await adminAfter.json()).toMatchObject({
      available: true,
      documentName: "EBMB Sponsorship Terms.pdf",
    });
  });
});
