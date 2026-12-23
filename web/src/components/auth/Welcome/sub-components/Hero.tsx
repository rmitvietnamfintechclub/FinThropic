import { Reveal, RevealText } from "@/common/ui/brand/Reveal";
import { PillLink } from "./PillLink";

// The first screen. The particles (ParticleStage) burst and form the mark above this text.
export function Hero() {
  return (
    <section className="mx-auto flex min-h-svh max-w-[88rem] flex-col items-center justify-end px-5 pt-[58svh] pb-16 text-center sm:px-8">
      <RevealText
        as="h1"
        parts={["FinThropic"]}
        stagger={0}
        delay={900}
        className="text-[clamp(3.25rem,13vw,10.5rem)] leading-[0.95] font-bold tracking-[-0.045em]"
      />
      <Reveal delay={1100} className="mt-4">
        <p className="text-lg text-[#c9d2f5] sm:text-2xl">Every club answer, with its source.</p>
      </Reveal>
      <Reveal delay={1300} className="mt-7">
        <PillLink href="/sign-in" tone="gold">
          Sign in
        </PillLink>
      </Reveal>
    </section>
  );
}
