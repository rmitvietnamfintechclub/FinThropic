# 0006 shadcn/ui for shared UI

Status: accepted, amended by ADR 0021 (2026-12-02)
Date: 2026-11-15   Decided by: Project Leader

## Context
The proposal asks for a small, consistent design system on Tailwind. Every folder directly under `src/components/` is a feature group, and packages may not import each other (ADR 0007, ADR 0011), so shared UI parts need a home outside `src/components/`.

## Options
1. shadcn/ui: the CLI copies component source into the repo; we own and can change every file. Runtime libraries are small (`@base-ui/react` primitives, `class-variance-authority`, `cn`, `lucide-react`).
2. A packaged component library (MUI, Chakra): versioned upgrades, but styling fights Tailwind and the bundle is larger.
3. Hand-written components: full control, but accessibility (focus, keyboard, ARIA) has to be rebuilt and tested by us.

## Decision
Option 1, preset `base-nova` (Base UI primitives, neutral palette), chosen by `shadcn init -d`.
- Components live in `web/src/common/ui/` and the helper in `web/src/common/lib/utils.ts`, set through the `components.json` aliases (`@/common`, `@/common/ui`, `@/common/lib`, `@/common/lib/utils`, `@/hooks`). Nothing goes in `src/components/ui/` or `src/lib/`.
- Add a component with `bun x shadcn@latest add <name>` from `web/`. Generated files are kept as the CLI writes them (they import `cn` from the `cn` package) so later updates diff cleanly.
- The `shadcn` package is a dev dependency: it is only needed at build time for `@import "shadcn/tailwind.css"`.
- componentry.dev and other registries install through the same CLI. Check the licence of every third-party component before adding it.

## Consequences
- Pages and packages import UI from `@/common/ui/...`. A feature that needs a variant wraps the shared component inside its own package instead of editing `common/ui` for one screen.
- Theme tokens are CSS variables in `src/app/globals.css`. Dark mode follows a `.dark` class. Light is the default; on `/chat` and `/admin` a signed-in person may choose Dark or System mode and one of four theme colours, and welcome, sign-in and consent stay light (ADR 0021, decided 2026-12-02).
- Animated components are allowed, including on the chat screens. Each new animated block is judged on Lighthouse performance and accessibility at 360 px, bundle size and `prefers-reduced-motion` support, and the numbers go in the pull request (ADR 0021).
- A component used by only one page lives in that page's package; `common/ui` keeps what two or more pages use (ADR 0021).
