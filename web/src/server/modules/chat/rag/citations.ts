import "server-only";

/** Matches numeric citation markers such as `[1]` and comma lists `[1, 2]`. */
export const CITATION_MARKER_REGEX = /\[(\d+(?:\s*,\s*\d+)*)\]/g;

/** Extract all numeric citation markers (`[1]` and `[1, 2]`) in order of appearance. */
export function extractCitationNumbers(text: string): number[] {
  return [...text.matchAll(CITATION_MARKER_REGEX)].flatMap((match) =>
    match[1]
      .split(",")
      .map((part) => Number(part.trim()))
      .filter((n) => Number.isInteger(n)),
  );
}
