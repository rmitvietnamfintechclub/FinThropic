import { FloatingLogo } from "@/common/ui/brand/FloatingLogo";
import { BRAND_FILLS } from "@/common/ui/brand/fills";
import { Reveal } from "@/common/ui/brand/Reveal";
import MaskedHeading from "@/common/ui/MaskedHeading";
import { HEADLINE_LINES } from "./headline";
import { LiquidCanvas } from "./LiquidCanvas";
import { PillLink } from "./PillLink";

// Stacking: logo (0), liquid canvas (1), text and controls (2). Text in the hero is always ink,
// because the gold trail can pass under it and muted text fails contrast on gold.
export function Hero() {
  return (
    <section className="relative isolate flex min-h-svh flex-col overflow-hidden rounded-b-[2rem] border-b bg-white">
      <LiquidCanvas />

      <div className="mx-auto grid w-full max-w-[88rem] flex-1 content-center items-center gap-8 px-5 pt-36 pb-10 sm:px-8 sm:pt-28 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] lg:gap-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,36rem)]">
        <Reveal className="justify-self-center lg:col-start-2 lg:row-start-1" delay={300} y={0}>
          <FloatingLogo className="w-[min(18rem,78vw)] sm:w-96 lg:w-[28rem] xl:w-[36rem]" />
        </Reveal>

        <div className="relative z-[2] flex flex-col gap-6 lg:col-start-1 lg:row-start-1">
          <Reveal delay={250}>
            <MaskedHeading
              lines={HEADLINE_LINES}
              fills={BRAND_FILLS}
              className="text-4xl leading-[1.1] font-bold tracking-tight sm:text-5xl lg:text-4xl xl:text-5xl"
            />
          </Reveal>
          <Reveal delay={750} className="flex flex-wrap gap-3">
            <PillLink href="/sign-in">Sign in</PillLink>
          </Reveal>
        </div>
      </div>

      <Reveal delay={900} y={0} className="relative z-[2]">
        <div className="mx-auto flex max-w-[88rem] items-center justify-between gap-3 border-t border-ink/10 px-5 py-5 text-xs font-medium sm:px-8">
          <p>For club members</p>
          <p>English and Vietnamese</p>
        </div>
      </Reveal>
    </section>
  );
}
