import { describe, expect, it } from "vitest";
import type { ChatCitationDto } from "@/contracts/chat.dto";
import { citationPlace } from "./citationPlace";

const cite = (extra: Partial<ChatCitationDto>) =>
  ({ number: 1, documentName: "Doc", ...extra }) as ChatCitationDto;

describe("citationPlace", () => {
  it("prefers the label", () => {
    expect(citationPlace(cite({ label: "section 4 Budget", page: 3 }))).toBe("section 4 Budget");
  });
  it("falls back to the page", () => {
    expect(citationPlace(cite({ page: 3 }))).toBe("page 3");
  });
  it("is empty when neither is known", () => {
    expect(citationPlace(cite({}))).toBe("");
  });
});
