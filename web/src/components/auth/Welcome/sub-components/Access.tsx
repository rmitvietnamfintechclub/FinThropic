import Image from "next/image";
import { FinaleBlast } from "./FinaleBlast";
import { Letters } from "./Letters";
import { PauseButton } from "./PauseButton";
import { PillLink } from "./PillLink";
import { Rays } from "./Rays";

// The page ends as it began: the rays again, and who gets an account.
export function Access() {
  return (
    <section className="finale relative overflow-x-clip bg-[#010738] text-white">
      <div aria-hidden className="absolute inset-0">
        <Rays />
        <div className="absolute inset-0 bg-[radial-gradient(52rem_20rem_at_50%_46%,rgb(1_7_56/0.8)_30%,transparent)]" />
        <div className="absolute inset-x-0 top-0 h-40 bg-linear-to-b from-[#010738] to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-40 bg-linear-to-t from-[#010738] to-transparent" />
        <FinaleBlast />
      </div>
      <div className="relative mx-auto flex min-h-svh max-w-[80rem] flex-col px-5 pt-24 pb-6 sm:px-8">
        <div className="my-auto flex flex-col items-center gap-8 text-center">
          <h2 className="max-w-[12ch] text-[clamp(2.75rem,8.5vw,7.5rem)] leading-[0.93] font-bold tracking-[-0.05em] text-balance">
            <Letters text="Accounts are for" />{" "}
            <Letters text="club members." className="text-brand-gold" />
          </h2>
          <p className="finale-rest max-w-[50ch] text-lg leading-relaxed text-[#e3e8ff] sm:text-xl">
            A club admin creates your account and chooses who can read each document. There is no
            public sign-up.
          </p>
          <div className="finale-rest">
            <PillLink href="/sign-in" tone="gold">
              Sign in
            </PillLink>
          </div>
        </div>
        <div className="mt-16 flex flex-col gap-3 border-t border-white/25 pt-6 pr-14 text-sm text-[#e3e8ff] lg:flex-row lg:items-center lg:justify-between">
          <p className="flex items-center gap-2 font-medium">
            <Image
              src="/brand/fintech-club-mark.png"
              alt=""
              width={24}
              height={24}
              className="size-6 rounded bg-white p-0.5"
            />
            RMIT Vietnam FinTech Club
          </p>
          <p>The screens on this page show made-up questions and documents.</p>
        </div>
      </div>
      <PauseButton />
    </section>
  );
}
