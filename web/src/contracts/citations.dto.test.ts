import { describe, expect, it } from "vitest";
import { citationSourceDtoSchema } from "./citations.dto";

const available = {
  available: true,
  documentName: "Sample Club Handbook.pdf",
  place: { type: "pdf", page: 12 },
  passage: "The cited passage.",
};

describe("citationSourceDtoSchema, context (#408)", () => {
  it("accepts an answer without context, as before #408", () => {
    expect(citationSourceDtoSchema.parse(available)).toEqual(available);
  });

  it("accepts the text around the passage with the passage's place in it", () => {
    const withContext = {
      ...available,
      context: { text: "Before. The cited passage. After.", passageStart: 8, passageEnd: 26 },
    };
    const parsed = citationSourceDtoSchema.parse(withContext);
    expect(parsed).toEqual(withContext);
    if (parsed.available && parsed.context) {
      const { text, passageStart, passageEnd } = parsed.context;
      expect(text.slice(passageStart, passageEnd)).toBe("The cited passage.");
    }
  });

  it.each([
    ["an end past the text", { text: "Short.", passageStart: 0, passageEnd: 7 }],
    ["an empty span", { text: "Short.", passageStart: 3, passageEnd: 3 }],
    ["a start after the end", { text: "Short.", passageStart: 4, passageEnd: 2 }],
    ["a negative start", { text: "Short.", passageStart: -1, passageEnd: 2 }],
    ["an empty text", { text: "", passageStart: 0, passageEnd: 1 }],
  ])("refuses a context with %s", (_case, context) => {
    expect(citationSourceDtoSchema.safeParse({ ...available, context }).success).toBe(false);
  });

  it("never carries context on a refused citation", () => {
    expect(
      citationSourceDtoSchema.parse({
        available: false,
        context: { text: "Secret.", passageStart: 0, passageEnd: 7 },
      }),
    ).toEqual({ available: false });
  });
});
