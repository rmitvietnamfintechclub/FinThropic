import { GOLD, INK, NAVY } from "@/common/ui/brand/fills";
import type { MaskedWord } from "@/common/ui/MaskedHeading";

// The welcome headline. The first word of each line keeps its own colour (navy, gold, ink).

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
    { text: "justified", fill: INK },
    { text: "sources", fill: INK },
  ],
];
