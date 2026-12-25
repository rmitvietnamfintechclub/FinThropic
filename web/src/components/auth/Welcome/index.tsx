import { Access } from "./sub-components/Access";
import { Features } from "./sub-components/Features";
import { Hero } from "./sub-components/Hero";
import { SiteHeader } from "./sub-components/SiteHeader";
import { Smoke } from "./sub-components/Smoke";

// Package entry: view only. Guest welcome page (PBI-043). Design: docs/design/DESIGN.md.
// The pictures and the film are recordings of the app's own screens with made-up content (public/welcome).
export function Welcome() {
  // --night is the dark ground of the whole page.
  return (
    <div className="relative overflow-x-clip bg-white text-ink [--night:#010738]">
      <SiteHeader />
      <main>
        <Hero />
        <Features />
        <Access />
      </main>
      <Smoke />
    </div>
  );
}
