import { Reveal, RevealText } from "@/common/ui/brand/Reveal";

// One screen for each picture after the logo, in the same order as hooks/particleShapes.ts.
// Only facts about FinThropic: no sample question, answer or document name (PBI-043 AC1).
const CHAPTERS = [
  {
    title: "Ask in English or Vietnamese",
    text: "Type the way you talk. Vietnamese without tone marks works too, and the answer comes back in the language you used.",
  },
  {
    title: "It searches the club's own documents",
    text: "Each question goes through the documents a club admin has uploaded, and only the ones your account may open.",
  },
  {
    title: "Open the passage behind the answer",
    text: "Statements carry a number. Select it to read the passage it came from, with the name of the document.",
  },
  {
    title: "Not in the documents? It says so",
    text: "When the documents do not cover a question, FinThropic tells you instead of guessing.",
  },
];

export function Chapters() {
  return CHAPTERS.map(({ title, text }) => (
    <section
      key={title}
      className="mx-auto flex min-h-svh max-w-[88rem] flex-col justify-end px-5 pt-[56svh] pb-28 sm:px-8 md:justify-center md:py-32"
    >
      <div className="md:w-[46%]">
        <RevealText
          as="h2"
          parts={title.split(" ")}
          stagger={45}
          className="text-[clamp(2rem,4.6vw,4.25rem)] leading-[1.05] font-bold tracking-tight text-balance"
        />
        <Reveal delay={250} className="mt-6">
          <p className="max-w-[46ch] text-base leading-relaxed text-[#c9d2f5] sm:text-lg">{text}</p>
        </Reveal>
      </div>
    </section>
  ));
}
