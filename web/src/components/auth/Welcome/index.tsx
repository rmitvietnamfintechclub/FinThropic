import { About } from "./sub-components/About";
import { Hero } from "./sub-components/Hero";
import { SiteHeader } from "./sub-components/SiteHeader";
import "./welcome.css";

// Package entry: view only. Guest welcome page (PBI-043). Design: docs/design/DESIGN.md.
// An introduction in English with Sign in buttons, and no club content (PBI-043 AC1).
export function Welcome() {
  return (
    <div className="relative overflow-x-clip bg-white text-ink">
      <SiteHeader />
      <main>
        <Hero />
        <About />
      </main>
    </div>
  );
}
