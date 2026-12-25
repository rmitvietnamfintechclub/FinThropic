import { Access } from "./sub-components/Access";
import { Demo } from "./sub-components/Demo";
import { Features } from "./sub-components/Features";
import { Opening } from "./sub-components/Opening";
import { SiteHeader } from "./sub-components/SiteHeader";

// Package entry: view only. Guest welcome page (PBI-043). Design: docs/design/DESIGN.md.
// The pictures and the film are recordings of the app's own screens with made-up content (public/welcome).
export function Welcome() {
  // --night is the dark ground of the whole page.
  return (
    <div className="relative overflow-x-clip bg-white text-ink [--night:#010738]">
      <SiteHeader />
      <main>
        <Opening />
        <Demo />
        <Features />
        <Access />
      </main>
    </div>
  );
}
