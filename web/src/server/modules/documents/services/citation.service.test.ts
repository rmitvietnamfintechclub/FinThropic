import { describe, expect, it, vi } from "vitest";
import type { Role, Session } from "@/server/modules/auth";
import { DEFAULT_DOCX_SECTION } from "../constants/documents.constants";
import type {
  AccessLevel,
  AccessibleChunk,
  CitationRepository,
  DocumentFileType,
  DocumentStatus,
} from "../interfaces/documents.interface";
import { DefaultCitationService } from "./citation.service";

const CHUNK_ID = "0b7c1a52-9a3e-4f43-8d0e-6f1d2c3b4a51";

function sessionOf(role: Role, accessToken = `${role}-token`): Session {
  return { userId: `${role}-user`, role, accessToken };
}

function makeChunk(overrides: Partial<AccessibleChunk> = {}): AccessibleChunk {
  return {
    documentId: "d0000000-0000-4000-8000-000000000001",
    chunkIndex: 0,
    documentName: "Club handbook.pdf",
    fileType: "pdf",
    text: "Membership dues are paid each semester.",
    page: 3,
    section: null,
    sheet: null,
    row: null,
    ...overrides,
  };
}

function fakeRepository(chunk: AccessibleChunk | null) {
  return {
    findAccessibleChunk: vi
      .fn<CitationRepository["findAccessibleChunk"]>()
      .mockResolvedValue(chunk),
    findPlaceChunks: vi.fn<CitationRepository["findPlaceChunks"]>().mockResolvedValue([]),
  };
}

describe("DefaultCitationService.open", () => {
  it("passes the caller's access token and chunk id to the repository", async () => {
    const repo = fakeRepository(makeChunk());
    const service = new DefaultCitationService(repo);
    const session = sessionOf("member", "jwt-member-123");

    await service.open(CHUNK_ID, session);

    expect(repo.findAccessibleChunk).toHaveBeenCalledWith("jwt-member-123", CHUNK_ID);
  });

  it("returns the pdf place, document name, and passage for a readable pdf chunk", async () => {
    const service = new DefaultCitationService(fakeRepository(makeChunk()));

    await expect(service.open(CHUNK_ID, sessionOf("member"))).resolves.toEqual({
      available: true,
      documentName: "Club handbook.pdf",
      place: { type: "pdf", page: 3 },
      passage: "Membership dues are paid each semester.",
    });
  });

  it("returns the docx section when present, and falls back to Start of document when headingless", async () => {
    const withHeading = new DefaultCitationService(
      fakeRepository(
        makeChunk({
          documentName: "Policy.docx",
          fileType: "docx",
          page: null,
          section: "3.2 Budget",
        }),
      ),
    );
    await expect(withHeading.open(CHUNK_ID, sessionOf("member"))).resolves.toEqual({
      available: true,
      documentName: "Policy.docx",
      place: { type: "docx", section: "3.2 Budget" },
      passage: "Membership dues are paid each semester.",
    });

    const headingless = new DefaultCitationService(
      fakeRepository(
        makeChunk({
          documentName: "Policy.docx",
          fileType: "docx",
          page: null,
          section: null,
        }),
      ),
    );
    await expect(headingless.open(CHUNK_ID, sessionOf("member"))).resolves.toEqual({
      available: true,
      documentName: "Policy.docx",
      place: { type: "docx", section: DEFAULT_DOCX_SECTION },
      passage: "Membership dues are paid each semester.",
    });

    const blankSection = new DefaultCitationService(
      fakeRepository(
        makeChunk({
          documentName: "Policy.docx",
          fileType: "docx",
          page: null,
          section: "   ",
        }),
      ),
    );
    await expect(blankSection.open(CHUNK_ID, sessionOf("member"))).resolves.toEqual({
      available: true,
      documentName: "Policy.docx",
      place: { type: "docx", section: DEFAULT_DOCX_SECTION },
      passage: "Membership dues are paid each semester.",
    });
  });

  it("returns sheet and row for an xlsx chunk and row only for a csv chunk", async () => {
    const xlsxService = new DefaultCitationService(
      fakeRepository(
        makeChunk({
          documentName: "Budget.xlsx",
          fileType: "xlsx",
          page: null,
          sheet: "Events",
          row: 12,
        }),
      ),
    );
    await expect(xlsxService.open(CHUNK_ID, sessionOf("ebmb"))).resolves.toEqual({
      available: true,
      documentName: "Budget.xlsx",
      place: { type: "xlsx", sheet: "Events", row: 12 },
      passage: "Membership dues are paid each semester.",
    });

    const csvService = new DefaultCitationService(
      fakeRepository(
        makeChunk({
          documentName: "Roster.csv",
          fileType: "csv",
          page: null,
          row: 5,
        }),
      ),
    );
    await expect(csvService.open(CHUNK_ID, sessionOf("ebmb"))).resolves.toEqual({
      available: true,
      documentName: "Roster.csv",
      place: { type: "csv", row: 5 },
      passage: "Membership dues are paid each semester.",
    });
  });

  it("returns only { available: false } when the repository returns null", async () => {
    const service = new DefaultCitationService(fakeRepository(null));
    const result = await service.open(CHUNK_ID, sessionOf("member"));

    expect(result).toEqual({ available: false });
    expect(Object.keys(result)).toEqual(["available"]);
  });

  it.each([
    ["pdf without page", { fileType: "pdf", page: null }],
    ["pdf with zero page", { fileType: "pdf", page: 0 }],
    ["pdf with non-integer page", { fileType: "pdf", page: 1.5 }],
    ["xlsx without sheet", { fileType: "xlsx", page: null, sheet: null, row: 4 }],
    ["xlsx with blank sheet", { fileType: "xlsx", page: null, sheet: "  ", row: 4 }],
    ["xlsx without row", { fileType: "xlsx", page: null, sheet: "Events", row: null }],
    ["xlsx with negative row", { fileType: "xlsx", page: null, sheet: "Events", row: -1 }],
    ["csv without row", { fileType: "csv", page: null, row: null }],
    ["csv with zero row", { fileType: "csv", page: null, row: 0 }],
    ["unknown file type", { fileType: "pptx" as unknown as DocumentFileType, page: 1 }],
    ["blank document name", { documentName: "   " }],
    ["blank passage text", { text: " \n\t " }],
  ] as const)("fails closed to { available: false } on corrupt row (%s)", async (_case, patch) => {
    const service = new DefaultCitationService(fakeRepository(makeChunk(patch)));
    const result = await service.open(CHUNK_ID, sessionOf("member"));

    expect(result).toEqual({ available: false });
    expect(Object.keys(result)).toEqual(["available"]);
  });
});

// AC3 / TC3 (#112): reclassifying a document to ebmb hides an old citation from a Member with no
// document name, place, or passage, while EBMB and Admin callers can still open it.
describe("DefaultCitationService live access re-check (AC3 / TC3)", () => {
  function rlsBackedStore(initial: { accessLevel: AccessLevel; status: DocumentStatus }) {
    let document: { accessLevel: AccessLevel; status: DocumentStatus } | null = { ...initial };
    const tokenLevel: Record<string, AccessLevel> = {
      "member-token": "member",
      "ebmb-token": "ebmb",
      "admin-token": "ebmb",
    };
    const chunk = makeChunk({
      documentName: "Board Minutes 2026.pdf",
      text: "Confidential EBMB sponsorship terms.",
      page: 2,
    });

    const repo: CitationRepository = {
      async findAccessibleChunk(accessToken, chunkId) {
        if (!document || chunkId !== CHUNK_ID || document.status !== "ready") return null;
        const callerLevel = tokenLevel[accessToken];
        if (!callerLevel) return null;
        if (document.accessLevel === "ebmb" && callerLevel !== "ebmb") return null;
        return chunk;
      },
      // The same live rules for the surrounding text (#408).
      async findPlaceChunks(accessToken) {
        if (!document || document.status !== "ready") return [];
        const callerLevel = tokenLevel[accessToken];
        if (!callerLevel) return [];
        if (document.accessLevel === "ebmb" && callerLevel !== "ebmb") return [];
        return [{ chunkIndex: chunk.chunkIndex, text: chunk.text }];
      },
    };

    return {
      service: new DefaultCitationService(repo),
      reclassify(level: AccessLevel) {
        if (document) document.accessLevel = level;
      },
      setStatus(status: DocumentStatus) {
        if (document) document.status = status;
      },
      remove() {
        document = null;
      },
    };
  }

  it("hides a previously openable citation from a member after reclassification to ebmb, while ebmb and admin still open it", async () => {
    const store = rlsBackedStore({ accessLevel: "member", status: "ready" });
    const member = sessionOf("member");
    const ebmb = sessionOf("ebmb");
    const admin = sessionOf("admin");

    // Before reclassification: member can open the citation.
    await expect(store.service.open(CHUNK_ID, member)).resolves.toMatchObject({
      available: true,
      documentName: "Board Minutes 2026.pdf",
      place: { type: "pdf", page: 2 },
      passage: "Confidential EBMB sponsorship terms.",
    });

    // Admin reclassifies the document from member to ebmb.
    store.reclassify("ebmb");

    // Member opens the same old citation: refused with no name, place, or passage.
    const memberAfter = await store.service.open(CHUNK_ID, member);
    expect(memberAfter).toEqual({ available: false });
    expect(Object.keys(memberAfter)).toEqual(["available"]);

    // EBMB and Admin can still open the citation.
    await expect(store.service.open(CHUNK_ID, ebmb)).resolves.toMatchObject({
      available: true,
      documentName: "Board Minutes 2026.pdf",
    });
    await expect(store.service.open(CHUNK_ID, admin)).resolves.toMatchObject({
      available: true,
      documentName: "Board Minutes 2026.pdf",
    });
  });

  it("returns only { available: false } after a document is deleted or leaves ready status", async () => {
    const store = rlsBackedStore({ accessLevel: "ebmb", status: "ready" });
    const admin = sessionOf("admin");

    store.setStatus("processing");
    expect(await store.service.open(CHUNK_ID, admin)).toEqual({ available: false });

    store.setStatus("ready");
    expect(await store.service.open(CHUNK_ID, admin)).toMatchObject({ available: true });

    store.remove();
    const afterDelete = await store.service.open(CHUNK_ID, admin);
    expect(afterDelete).toEqual({ available: false });
    expect(Object.keys(afterDelete)).toEqual(["available"]);
  });
});

describe("DefaultCitationService.open, context (#408)", () => {
  it("adds the text around the passage, read with the caller's token", async () => {
    const repo = fakeRepository(makeChunk({ chunkIndex: 1, text: "Dues are paid each semester." }));
    repo.findPlaceChunks.mockResolvedValue([
      { chunkIndex: 0, text: "Joining is free." },
      { chunkIndex: 1, text: "Dues are paid each semester." },
    ]);
    const source = await new DefaultCitationService(repo).open(
      CHUNK_ID,
      sessionOf("member", "jwt-1"),
    );

    expect(repo.findPlaceChunks).toHaveBeenCalledWith(
      "jwt-1",
      expect.objectContaining({ chunkIndex: 1, page: 3 }),
    );
    expect(source).toMatchObject({
      available: true,
      passage: "Dues are paid each semester.",
      context: {
        text: "Joining is free.\nDues are paid each semester.",
        passageStart: 17,
        passageEnd: 45,
      },
    });
  });

  it("returns the passage alone when the neighbours cannot be read", async () => {
    const repo = fakeRepository(makeChunk());
    repo.findPlaceChunks.mockRejectedValue(new Error("timeout"));
    const source = await new DefaultCitationService(repo).open(CHUNK_ID, sessionOf("member"));
    expect(source).toMatchObject({
      available: true,
      passage: "Membership dues are paid each semester.",
    });
    expect(source).not.toHaveProperty("context");
  });

  it("returns the passage alone when the cited chunk is not among its neighbours", async () => {
    const repo = fakeRepository(makeChunk({ chunkIndex: 5 }));
    repo.findPlaceChunks.mockResolvedValue([{ chunkIndex: 0, text: "Other text." }]);
    const source = await new DefaultCitationService(repo).open(CHUNK_ID, sessionOf("member"));
    expect(source).not.toHaveProperty("context");
  });

  it("never reads neighbours for a citation the caller may not open", async () => {
    const repo = fakeRepository(null);
    const source = await new DefaultCitationService(repo).open(CHUNK_ID, sessionOf("member"));
    expect(source).toEqual({ available: false });
    expect(repo.findPlaceChunks).not.toHaveBeenCalled();
  });
});
