import { getImageProps } from "next/image";
import { Reveal } from "@/common/ui/brand/Reveal";
import { AppWindow } from "./AppWindow";
import { Headline } from "./Headline";
import { PauseButton } from "./PauseButton";
import { PillLink } from "./PillLink";
import { Blast, Rays } from "./Rays";
import "./welcome.css";

const ALT =
  "The FinThropic chat: a question about getting a club event approved, the answer with numbered sources, and the cited passage open beside it.";

// Phones and tablets get the phone layout: the wide one would be too small to read.
function ChatScreen() {
  const shared = { alt: ALT, loading: "eager", fetchPriority: "high" } as const;
  const wide = getImageProps({
    ...shared,
    src: "/welcome/chat.webp",
    width: 2208,
    height: 1280,
    sizes: "(min-width: 80rem) 60rem, 95vw",
  }).props;
  const phone = getImageProps({
    ...shared,
    src: "/welcome/chat-phone.webp",
    width: 780,
    height: 1400,
    sizes: "(min-width: 28rem) 26rem, 92vw",
  }).props;
  return (
    <picture>
      <source media="(min-width: 1024px)" srcSet={wide.srcSet} sizes={wide.sizes} />
      {/* eslint-disable-next-line jsx-a11y/alt-text -- alt is in the props */}
      <img {...phone} className="block h-auto w-full" />
    </picture>
  );
}

export function Hero() {
  return (
    <section className="relative overflow-clip bg-[#010738] text-white">
      {/* At most one screen tall, so the rays start behind the words on a phone too. */}
      <div aria-hidden className="hero-rays absolute inset-x-0 top-0 h-full max-h-svh">
        <Rays rise={190} />
        {/* Keeps the words and the header readable over the rays. */}
        <div className="absolute inset-0 bg-[radial-gradient(48rem_16rem_at_50%_18rem,rgb(1_7_56/0.85)_35%,transparent)]" />
        <div className="absolute inset-x-0 top-0 h-32 bg-linear-to-b from-[#010738]/90 to-transparent" />
        <Blast />
      </div>
      <div className="relative mx-auto flex max-w-[80rem] flex-col items-center px-5 pt-24 pb-20 sm:px-8 lg:pb-72">
        <div className="flex flex-col items-center text-center">
          <Headline />
          <Reveal delay={1150} className="mt-4 flex flex-col items-center gap-5">
            <p className="max-w-[54ch] text-base leading-relaxed text-[#e3e8ff] sm:text-lg">
              FinThropic is the RMIT Vietnam FinTech Club&apos;s assistant. It answers members from
              the club&apos;s own documents and shows the passage behind each answer.
            </p>
            <PillLink href="/sign-in" tone="gold">
              Sign in
            </PillLink>
          </Reveal>
        </div>
        <div className="hero-dive-space mt-8 w-full max-w-[26rem] lg:max-w-[52rem] xl:max-w-[60rem]">
          <div className="hero-dive">
            <div className="hero-window">
              <AppWindow picture={<ChatScreen />} />
            </div>
          </div>
        </div>
      </div>
      <PauseButton />
    </section>
  );
}
