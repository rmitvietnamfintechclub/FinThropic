import type { ReactNode } from "react";
import { BRAND_FILLS, INK, NAVY } from "@/common/ui/brand/fills";
import { Reveal } from "@/common/ui/brand/Reveal";
import { Card } from "@/common/ui/card";
import MaskedHeading, { type MaskedWord } from "@/common/ui/MaskedHeading";

/** A heading in the brand fills: the first words navy, the rest ink. */
function title(navy: string, ink: string): MaskedWord[][] {
  return [
    [
      ...navy.split(" ").map((text) => ({ text, fill: NAVY })),
      ...ink.split(" ").map((text) => ({ text, fill: INK })),
    ],
  ];
}

// Outside the components, so a heading is not measured again on every key press.
export const TITLES = {
  forgot: title("Forgot your", "password?"),
  checkEmail: title("Check your", "email"),
  setNew: title("Set a new", "password"),
  setFirst: title("Set your", "password"),
  link: title("This link", "doesn't work"),
  refused: title("Password", "refused"),
  done: title("Password", "set"),
};

/** The card of every step, in the look of the sign-in form. */
export function ResetCard({ heading, children }: { heading: MaskedWord[][]; children: ReactNode }) {
  return (
    <Reveal delay={200} className="w-full max-w-md">
      <Card className="gap-5 overflow-visible rounded-[2rem] bg-white p-6 text-base text-ink sm:p-8">
        <MaskedHeading
          lines={heading}
          fills={BRAND_FILLS}
          className="text-3xl leading-[1.15] font-bold tracking-tight sm:text-4xl"
          drift={16}
          parallax={14}
        />
        {children}
      </Card>
    </Reveal>
  );
}
