"use client";

import { CircleAlert } from "lucide-react";
import { BRAND_FILLS, INK, NAVY } from "@/common/ui/brand/fills";
import { Reveal } from "@/common/ui/brand/Reveal";
import { Card } from "@/common/ui/card";
import MaskedHeading, { type MaskedWord } from "@/common/ui/MaskedHeading";
import { DRAFT_LABEL, NOTICE_IS_DRAFT, NOTICE_SECTIONS } from "./noticeContent";
import { ChoiceButtons } from "./sub-components/ChoiceButtons";
import { useConsentNotice } from "./hooks/useConsentNotice.hook";

// Outside the component, so the heading is not measured again on every render.
const TITLE: MaskedWord[][] = [
  [
    { text: "Privacy", fill: NAVY },
    { text: "notice", fill: INK },
  ],
];

// Package entry: view only. The privacy notice a person accepts or declines at first sign-in
// (PBI-016.2, #109). Design: docs/design/DESIGN.md. The text is a draft until approved
// (noticeContent.ts).
export function ConsentNotice() {
  const { pending, accept, decline } = useConsentNotice();

  return (
    <Reveal delay={200} className="w-full max-w-2xl">
      <Card className="gap-5 rounded-[2rem] bg-white p-6 text-base text-ink sm:p-8">
        <div className="flex flex-col gap-2">
          <MaskedHeading
            lines={TITLE}
            fills={BRAND_FILLS}
            className="text-3xl leading-[1.15] font-bold tracking-tight sm:text-4xl"
            drift={16}
            parallax={14}
          />
          <p>Please read this notice before you use FinThropic.</p>
        </div>

        {NOTICE_IS_DRAFT && (
          <p className="flex gap-2.5 rounded-xl bg-brand-gold p-3 text-sm font-medium">
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            {DRAFT_LABEL}
          </p>
        )}

        {/* Scrolls on its own, so both buttons stay in view. Focusable for keyboard scrolling. */}
        <div
          role="region"
          aria-label="Privacy notice text"
          tabIndex={0}
          className="max-h-[38svh] min-h-40 overflow-y-auto rounded-xl border p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink focus-visible:outline-solid sm:p-5"
        >
          {NOTICE_SECTIONS.map((section) => (
            // At most about 70 characters a line (THEME.md), even where the card is wider.
            <section key={section.title} className="mb-5 max-w-[70ch] last:mb-0">
              <h2 className="font-semibold">{section.title}</h2>
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph} className="mt-2 text-sm leading-relaxed">
                  {paragraph}
                </p>
              ))}
            </section>
          ))}
        </div>

        <p className="text-sm text-ink-muted">
          You need to accept to use FinThropic. If you decline, you return to sign-in.
        </p>

        <ChoiceButtons pending={pending} onAccept={accept} onDecline={decline} />
      </Card>
    </Reveal>
  );
}
