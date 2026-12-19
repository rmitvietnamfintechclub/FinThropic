import { describe, expect, it } from "vitest";
import { storageName, storagePath } from "./storage.model";

describe("storageName", () => {
  it("keeps a readable ASCII name for a Vietnamese one", () => {
    // The same cases as scripts/load-drive-files.py, so both write the same keys.
    expect(storageName("Học phí [Đợt 1].pdf")).toBe("Hoc phi _Dot 1_.pdf");
    expect(storageName("Plan (v2) & notes.docx")).toBe("Plan (v2) & notes.docx");
  });

  it("replaces a slash, so a name never adds a folder", () => {
    expect(storageName("a/b\\c.csv")).toBe("a_b_c.csv");
  });

  it("puts the file under its document id", () => {
    expect(storagePath("11111111-1111-4111-8111-111111111111", "Quy chế.pdf")).toBe(
      "11111111-1111-4111-8111-111111111111/Quy che.pdf",
    );
  });
});
