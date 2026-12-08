# 0021 Animated components on chat, one-page components, and appearance settings

Status: accepted
Date: 2026-12-01   Decided by: Quoc Khanh (2 Dec 2026)

## Context
ADR 0006 says: no animated components on the chat screens until each is judged on Lighthouse
performance and accessibility at 360 px, bundle size and `prefers-reduced-motion`; components
come through the shadcn CLI into `common/ui`; and the app is light only until a theme decision.
The chat now uses two components adapted from React Bits (Prompt Bar and Thought Line), and a
signed-in person can choose dark mode and a theme colour. This proposes changes to those three
points. The rest of ADR 0006 stands.

## Options
1. Follow ADR 0006 as it is: a plain input and status line, light only. Least code, but it drops
   the design Frontend 3 chose.
2. Allow these, with the measurements recorded and conditions for later ones.
3. Allow animated blocks freely: no gate, and the chat can slow down without anyone noticing.

## Decision
Option 2. Accepted by the Project Leader on 2 December 2026: Prompt Bar and Thought Line on the
chat, dark mode and the theme colours are allowed. ADR 0006 is amended to match in a separate
pull request.

**Measurements**, production build, `/chat` at 360 px, 1 December 2026, compared with the same
build using a plain input and a plain status line instead:

| Check | With Prompt Bar and Thought Line | Plain versions | Difference |
| --- | --- | --- | --- |
| JavaScript sent, compressed | 256 150 bytes | 254 727 bytes | +1 423 bytes |
| CSS sent, compressed | 14 889 bytes | 13 487 bytes | +1 402 bytes |
| New packages | none | none | none |
| Reduced motion | all CSS animation off; the send icon changes without a transition | | |
| Lighthouse accessibility at 360 px (5 runs) | 100 every run | 100 every run | none |
| Lighthouse performance at 360 px (5 runs, median and range) | 90 (87 to 91) | 91 (89 to 94) | 1 point, ranges overlap |
| Largest contentful paint, median | 993 ms | 997 ms | |
| Total blocking time, median | 398 ms | 388 ms | |
| Cumulative layout shift | 0 | 0 | none |

**How, and what it does not show.** Lighthouse 13.6.0, mobile, 360 × 740, 2 December 2026, on one
developer laptop with little free memory, against a local production build. The first-visit intro
video was switched off by blocking `intro-gate.js`, and the final screenshot of all ten runs was
checked to show the chat. These runs show no meaningful difference. In a production build the
history and account routes answer 404, so the page measured is an empty chat. Lighthouse measures
loading: it does not cover typing, or the animation while an answer is awaited. It also does not
include the intro that a first visit plays.

An earlier set of three runs, recorded in commit 9ba5b92, was wrong and is replaced: it left the
intro on, so the largest paint was the intro video and most runs ended with it still covering the
chat.

**Where components live.** A component used by only one page lives in that page's package, in
`sub-components/`; `common/ui` keeps what two or more pages use. This covers Prompt Bar and
Thought Line (chat), and Sling Button and the shadcn `input` and `label` (sign-in).
`bun x shadcn@latest add` still writes to `common/ui`; move the file if one page uses it, and
move it back when a second page needs it.

**Appearance.** Light stays the default. A signed-in person may choose Dark or System, one of
four theme colours (the club's by default), square corners and larger text, on `/chat` and
`/admin` only. Welcome, sign-in and consent stay light. Colours are theme tokens in
`globals.css` (`docs/design/THEME.md`, "Appearance"). The choice is kept in the browser.

## Consequences
- A later animated block needs the same table before it is added.
- An updated shadcn `input` or `label` is moved by hand while one page uses it.
- New chat and admin screens must use the theme tokens, or dark mode breaks them.
- Contrast of the dark mode and extra theme colours is calculated from the colour values, not
  audited in a browser. In dark mode some button edges are below 3:1 against the page.
