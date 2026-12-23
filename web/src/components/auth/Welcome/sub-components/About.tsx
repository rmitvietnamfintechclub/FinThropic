import { Reveal, RevealText } from "@/common/ui/brand/Reveal";
import { PillLink } from "./PillLink";

const LEAD = "FinThropic is for the questions members really ask,";
const REST = "with answers you can trace back to the club's own documents.";

// The gold block that closes the page. Muted ink on gold is 4.1:1, so only the large statement
// (24 px and up) may use it; the small text below is full ink (docs/design/THEME.md).
export function About() {
  return (
    <section className="relative z-10 -mt-8 rounded-t-[2rem] bg-brand-gold">
      <div className="mx-auto max-w-[88rem] px-5 py-20 sm:px-8 lg:py-28">
        <RevealText
          as="h2"
          parts={`${LEAD} ${REST}`.split(" ")}
          mutedFrom={LEAD.split(" ").length}
          stagger={35}
          className="text-3xl leading-[1.12] font-medium tracking-tight text-balance sm:text-5xl lg:text-7xl"
        />
        <Reveal
          delay={200}
          className="mt-14 flex flex-col gap-8 border-t border-ink/20 pt-8 md:flex-row md:items-center md:justify-between"
        >
          <p className="max-w-[60ch] leading-relaxed">
            It is built for club members. A club admin creates each account and chooses who can read
            each document. There is no public sign-up.
          </p>
          <PillLink href="/sign-in">Sign in</PillLink>
        </Reveal>
      </div>
    </section>
  );
}
