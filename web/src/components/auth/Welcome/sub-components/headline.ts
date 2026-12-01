import type { MaskedFill, MaskedWord } from "@/common/ui/MaskedHeading";

// The welcome headline. The first word of each line keeps its own colour (navy, gold, ink); each
// colour is a moving piece of artwork in shades of that colour, seen through the letters.

/** Soft diagonal bands over a base colour, as an inline SVG: no file and no request. */
function art(base: string, light: string, deep: string): string {
  const band = (x: number, width: number, colour: string) =>
    `<path d="M${x} -60h${width}l-180 420h-${width}z" fill="${colour}"/>`;
  const bands = [0, 1, 2, 3, 4, 5]
    .map((i) => band(i * 150 - 40, 46, light) + band(i * 150 + 40, 30, deep))
    .join("");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 300" preserveAspectRatio="none">` +
    `<defs><filter id="b" x="-20%" y="-20%" width="140%" height="140%">` +
    `<feGaussianBlur stdDeviation="14"/></filter></defs>` +
    `<rect width="640" height="300" fill="${base}"/><g filter="url(#b)">${bands}</g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const NAVY = 0;
const GOLD = 1;
const INK = 2;

export const HEADLINE_FILLS: MaskedFill[] = [
  { color: "#020d65", src: art("#020d65", "#3d63f0", "#000533") },
  { color: "#e4b550", src: art("#e4b550", "#f6cf6a", "#9a6508") },
  { color: "#171717", src: art("#171717", "#4a5290", "#000000") },
];

export const HEADLINE_LINES: MaskedWord[][] = [
  [
    { text: "Ask", fill: NAVY },
    { text: "FinThropic", fill: INK },
  ],
  [
    { text: "Get", fill: GOLD },
    { text: "answers", fill: INK },
  ],
  [
    { text: "From", fill: INK },
    { text: "justify", fill: INK },
    { text: "sources", fill: INK },
  ],
];
