import { About } from "./sub-components/About";
import { Chapters } from "./sub-components/Chapters";
import { Hero } from "./sub-components/Hero";
import { ParticleStage } from "./sub-components/ParticleStage";
import { SiteHeader } from "./sub-components/SiteHeader";

// Package entry: view only. Guest welcome page (PBI-043). Design: docs/design/DESIGN.md.
// An introduction in English with Sign in buttons, and no club content (PBI-043 AC1).
export function Welcome() {
  return (
    <div className="relative overflow-x-clip bg-white text-ink">
      <SiteHeader />
      <main>
        <ParticleStage>
          <Hero />
          <Chapters />
        </ParticleStage>
        <About />
      </main>
    </div>
  );
}
