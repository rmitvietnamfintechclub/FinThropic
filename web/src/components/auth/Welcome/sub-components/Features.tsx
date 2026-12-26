import Image from "next/image";
import type { CSSProperties } from "react";
import { Bands } from "./Bands";
import { Decode } from "./Decode";
import { TiltCard } from "./TiltCard";
import "./styles/cards.css";

// Widths and heights are three times the app's own size, for sharp text when enlarged.
const CARDS = [
  {
    title: "Ask in English or Vietnamese",
    text: "Vietnamese works without tone marks too. The answer comes back in the language you used.",
    src: "/welcome/vietnamese.webp",
    alt: "A question in Vietnamese without tone marks, answered in Vietnamese with one source.",
    width: 1170,
    height: 852,
    look: "bg-[#1226a8] text-white",
    effect: "decode",
  },
  {
    title: "Search only what you may read",
    text: "An admin sets who can read each document. Answers never use one your account cannot open.",
    src: "/welcome/documents.webp",
    alt: "The admin's document list, with an access level beside each file name.",
    width: 1176,
    height: 705,
    look: "bg-brand-gold text-ink",
    effect: "scan",
  },
  {
    title: "Get a straight no",
    text: "When the documents do not cover a question, FinThropic says so instead of guessing.",
    src: "/welcome/not-found.webp",
    alt: "A question about parking, with the reply that the club documents do not cover it.",
    width: 1170,
    height: 618,
    look: "bg-white text-ink",
    effect: "stamp",
  },
];

export function Features() {
  return (
    <section className="bg-(--night) text-white">
      <h2 className="mx-auto max-w-[88rem] px-5 pt-20 pb-14 text-center text-[clamp(2.75rem,8vw,7rem)] leading-[0.93] font-bold tracking-[-0.05em] text-balance sm:px-8 lg:pt-32 lg:pb-20">
        Answers <span className="text-brand-gold">you can check</span> yourself
      </h2>
      <div className="mx-auto max-w-[88rem] px-3 sm:px-6">
        <div className="stack relative z-1 flex flex-col gap-5">
          {CARDS.map(({ title, text, look, effect, alt, ...image }, index) => (
            <TiltCard
              key={title}
              style={{ "--i": index } as CSSProperties}
              className={`stack-card ${effect} grid items-center gap-10 overflow-clip rounded-[2rem] p-6 shadow-[0_-24px_60px_-20px_rgb(1_7_56/0.6)] sm:p-12 lg:grid-cols-[1fr_1.35fr] lg:gap-12 lg:p-14 ${look}`}
            >
              <div>
                <h3 className="text-[clamp(2.25rem,5vw,5rem)] leading-[0.96] font-bold tracking-[-0.045em] text-balance">
                  {effect === "decode" ? <Decode text={title} /> : title}
                </h3>
                <p className="mt-6 max-w-[38ch] text-lg leading-relaxed sm:text-xl">{text}</p>
              </div>
              <div className="stack-shot relative">
                <div className="tilt relative overflow-hidden rounded-2xl bg-white shadow-[0_30px_70px_-25px_rgb(1_7_56/0.65)] ring-1 ring-ink/10">
                  <Image
                    {...image}
                    alt={alt}
                    sizes="(min-width: 64rem) 44rem, 92vw"
                    className="h-auto w-full"
                  />
                </div>
                {effect === "stamp" ? (
                  <span aria-hidden className="stamp-mark">
                    NO
                  </span>
                ) : null}
              </div>
            </TiltCard>
          ))}
        </div>
      </div>
      <Bands />
    </section>
  );
}
