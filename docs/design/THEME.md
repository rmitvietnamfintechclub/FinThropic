# FinThropic theme

Visual values only. Layouts, components, pages and behaviour are in [DESIGN.md](DESIGN.md).

**Status:** the three main colours are set by Frontend 3. Anything marked **(default)** was chosen to make the theme usable and can be changed. The Project Leader has not yet approved this theme; see [Approval](#approval).

## Main colours

| Token | Value     | Share | Used for                                 |
| ----- | --------- | ----- | ---------------------------------------- |
| White | `#FFFFFF` | 60%   | Page background                          |
| Gold  | `#E4B550` | 30%   | Cards and panels; gold text on navy only |
| Navy  | `#020D65` | 10%   | Buttons only                             |

The shares describe the overall look. A single screen does not need to hit them exactly: a dense admin table or a long answer stays mostly white.

## Rules for gold and navy

1. **Never put gold text on white, or white text on gold.** The contrast is 1.9:1, and normal text needs 4.5:1.
2. **Gold is a surface.** Cards, panels, selected items and highlights are gold with ink text on top.
3. **Gold text appears only on navy**, which means on a navy button (8.83:1).
4. **Navy is for buttons only.** It is not used for text, links, headings, borders, icons outside buttons or focus outlines.
5. **Long content stays on white:** chat answers, tables, forms and the privacy notice. Gold frames or sits beside them.
6. **A gold edge is not enough to identify a control** (1.9:1 against white). Inputs and outline buttons use a darker border.

### Exception: the club name on the welcome page (Frontend 3)

"RMIT Vietnam FinTech Club" is written on the white page beside the mark in the header only, coloured like the club logo:

| Part         | Colour         |
| ------------ | -------------- |
| RMIT Vietnam | Ink `#171717`  |
| Fin          | Gold `#E4B550` |
| Tech Club    | Navy `#020D65` |

Weight 700, no background block.

Size 18 px on one line; 14 px on two lines below 640 px. The large copy in the hero was removed.

**Clear glass header** (adapted from React Bits `GlassSurface.tsx`):

| Part          | Value                                                                               |
| ------------- | ----------------------------------------------------------------------------------- |
| Shape         | floating bar, 8 px from the edges on phones, 12 to 16 px above 640 px; 24 px radius |
| Tint          | white at 12%, **no gold**                                                           |
| Frost         | 12 px blur; Chrome and Edge also bend the backdrop at the edges (6 px blur there)   |
| Light         | white sheen, rim from white to a faint ink edge, soft shadow                        |
| Date and time | white at 55% in a thin-bordered pill                                                |

Safari and Firefox show frosted glass without the bending. The header scrolls away with the page, so little passes behind it. A solid gold bar, a fully transparent header and gold-tinted glass were tried and replaced. **Do not add gold to the header again without a new decision.** This is a second exception to "no gradients" and "no shadows on cards".

This breaks rules 1 and 4 for this name only. The small gold "Fin" in the header is the hardest part to read. Gold on white is **1.9:1**. WCAG does not apply its contrast minimum to text that is part of a logo or brand name; whether this line counts is a judgement, so check it in the accessibility review. Do not use gold or navy text anywhere else, apart from the headline below.

### Masked Heading (sign-in, password and privacy notice pages)

Weight 700. The bands seen through the letters drift by about 26 px and lean up to 24 px away from the pointer. Reduced motion keeps them still. Before the mask is ready, and without script, it is plain coloured text.

### Exception: the dark welcome page (Project Leader, PBI-069)

| Part            | Colour                                                             |
| --------------- | ------------------------------------------------------------------ |
| Ground          | `#010738`                                                          |
| Text            | White; paragraphs `#E3E8FF`                                        |
| Sign in         | Gold with ink text, because navy cannot be seen on it              |
| Rays, lightning | Gold, white, `#2F4BFF` and `#5B78FF`                               |
| Cards           | `#1226A8` with white text, gold with ink text, white with ink text |

Only the welcome page is dark.

## Supporting colours (default)

Text, input borders and states cannot be built from the three main colours alone.

| Token           | Value                    | Used for                                                                                                                                    | Allowed on                                 |
| --------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Ink             | `#171717`                | Body text, headings, links, icons, focus outline                                                                                            | White, gold                                |
| Ink muted       | `#525252`                | Help text, timestamps, captions                                                                                                             | White. On gold only for large text (4.1:1) |
| Control border  | `#737373`                | Borders of inputs and outline buttons                                                                                                       | White                                      |
| Divider         | `#E5E5E5`                | Decorative lines and white card edges                                                                                                       | White                                      |
| Divider on gold | `#171717` at 20% opacity | Decorative lines inside gold cards                                                                                                          | Gold                                       |
| Error           | `#B91C1C`                | Error text and icons, destructive buttons                                                                                                   | White only (3.4:1 on gold fails)           |
| Success         | `#166534`                | Success text and icons; the green fill of a finished upload (token `success`, white text on it; in dark mode `#86EFAC` with `#14532D` text) | White                                      |

There is no warning colour: an amber would be too close to the gold. A warning uses an icon, ink text and a clear label. Colour never carries meaning alone.

## Contrast

| Text on background           | Ratio   | Result for normal text                                                                                  |
| ---------------------------- | ------- | ------------------------------------------------------------------------------------------------------- |
| Ink on white                 | 17.93:1 | Pass                                                                                                    |
| Ink on gold                  | 9.41:1  | Pass                                                                                                    |
| White on navy                | 16.83:1 | Pass                                                                                                    |
| Gold on navy                 | 8.83:1  | Pass                                                                                                    |
| Ink muted on white           | 7.81:1  | Pass                                                                                                    |
| Error on white               | 6.47:1  | Pass                                                                                                    |
| White on error               | 6.47:1  | Pass                                                                                                    |
| Success on white             | 7.13:1  | Pass                                                                                                    |
| Control border on white      | 4.74:1  | Pass (borders need 3:1)                                                                                 |
| Gold on white, white on gold | 1.9:1   | **Fail**                                                                                                |
| Ink muted on gold            | 4.1:1   | **Fail** for normal text. Pass for large text only (24 px and up; needs 3:1), as in the About statement |
| Error on gold                | 3.4:1   | **Fail**                                                                                                |

## Typography (default)

One family: **Geist**, already loaded by the app. Geist Mono is only for code inside answers. Both come from `next/font/google`, and Geist includes a Vietnamese subset. Check Vietnamese accents on screen when a Vietnamese screen is built.

| Style                      | Phone (360) | Desktop (1280) | Weight | Line height |
| -------------------------- | ----------- | -------------- | ------ | ----------- |
| Display (welcome headline) | 32 px       | 48 px          | 600    | 1.15        |
| Page title                 | 24 px       | 30 px          | 600    | 1.25        |
| Section title              | 18 px       | 20 px          | 600    | 1.35        |
| Body                       | 16 px       | 16 px          | 400    | 1.6         |
| Large body (introductions) | 16 px       | 18 px          | 400    | 1.6         |
| Small (help, meta)         | 14 px       | 14 px          | 400    | 1.5         |
| Button and label           | 14 to 16 px | 14 to 16 px    | 500    | 1.25        |

- Sentence case everywhere. No all-capital labels.
- Reading text is at most about 70 characters wide.
- Line height stays at 1.5 or more for body text, so stacked Vietnamese accents have room.
- Input text is at least 16 px, so phones do not zoom on focus.

## Spacing, shape and depth (default)

Style: **clean and minimal**.

- **Spacing scale:** 4, 8, 12, 16, 24, 32, 48, 64 px.
- **Page padding:** 16 px on phones, 32 px from 768 px.
- **Screen scale:** every size is in rem and the root size follows the screen: 16 px up to 1920 by 1080, then `min(0.8333vw, 1.4815vh)` up to 32 px (21.3 px at 2560 by 1440). The whole page grows as one piece, so nothing moves against anything else. The px values in these two files are at a 16 px root. Never give a box a fixed px size; use rem (`useRootScale` where a size is a number in code).
- **Radius:** the shadcn base `--radius: 0.625rem` (10 px) for buttons and inputs; 14 px for cards and panels.
- **Borders:** 1 px. A gold card needs no border.
- **Shadows:** none on cards. Only floating layers (dialog, menu, side sheet) have a shadow.
- **Gradients:** none in the interface, except the button light, headline fill and header glass below. The gradient belongs to the logo.

## Interaction and motion (default)

- **Focus:** 2 px ink outline, 2 px offset, on every interactive element. Never remove it.
- **Navy button hover:** 90% opacity.
- **More to scroll to:** a soft shadow at the edge of a table (`scroll-cue-x`) or list (`scroll-cue-y`), gone at the end.
- **Disabled:** 50% opacity, and say why nearby when the reason is not obvious.
- **Targets:** at least 44 by 44 px for touch.
- **Motion in the product (chat, admin):** 150 to 200 ms, only to show what changed.
  - Dialogs and menus fade and grow from 96% in 150 ms, drawers slide in from their edge in 200 ms, and both go back the same way: the classes `motion-backdrop`, `motion-pop`, `motion-drawer-left` and `motion-drawer-right` in `globals.css`. The dialog keeps its last content while it closes (`common/ui/WhileOpen`).
  - The buttons of the admin screens shrink to 97% while pressed.
  - Lists: grey rows on the first load (`common/ui/LoadingRows`), then the content fades in, 200 ms. A refresh does not move.
  - Admin pages: the new content fades in, 200 ms (`common/ui/PageTransition`); into and out of the roster import it also slides 16 px. The sidebar stays still. The browser's Back button does not animate (React skips it so that scrolling is restored).
- **Motion on the welcome page:**
  - The page opens with its own logo scene (`Opening.tsx`), so the logo intro does not play on `/`.
  - Blocks: fade and 16 to 48 px slide, 800 ms, `cubic-bezier(0.16, 1, 0.3, 1)`, once, on scrolling into view.
  - Heading lines and words: slide up from a clip, 900 ms, `cubic-bezier(0.215, 0.61, 0.355, 1)`; lines 120 ms apart, words 35 ms apart.
  - The letters of the name fly in on the first screen, and those of the last heading out of a burst of rays, once.
  - The dive into the logo, the cards and the bands follow the scroll (CSS scroll-driven animations), so they rest when the reader does.
  - Rays, lightning, the electric border and the film keep moving until the pause button is pressed.
- **Reduced motion:** no intro, no reveals, no burst. All content is visible at once.

## Logo

The welcome page uses the mark of the **FinThropic logo**: in the header, and in liquid metal on the first screen (`MoltenMark.tsx`, a shader whose shape was fitted to the file). Sign-in shows the whole logo, and its header the **FinTech Club mark**, whose gold and navy are exactly `#E4B550` and `#020D65`.

| File in `web/public/brand/`                         | What it is                                                         | Used                                                    |
| --------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------- |
| `finthropic-logo-reveal.mp4`                        | The orange-to-navy FinThropic logo, animated                       | The intro                                               |
| `finthropic-logo.png`                               | Its last frame, white removed (624 x 477)                          | The sign-in page, floating; the chat and admin sidebars |
| `finthropic-mark.png`                               | The mark alone, cut from the same file                             | The welcome header                                      |
| `web/src/app/icon.svg`                              | The mark as an SVG, traced from `finthropic-mark.png`              | The browser tab                                         |
| `web/src/app/favicon.ico`, `apple-icon.png`         | The same SVG as small pictures                                     | Older browsers; iPhone home screen                      |
| `fintech-club-mark.png`                             | Club mark only, transparent (167 x 167)                            | Header of the sign-in pages, foot of the welcome page   |
| `fintech-club-logo.png`                             | Club mark and "FINTECH CLUB", transparent                          | Not used now                                            |
| `docs/design/assets/fintech-club-logo-original.png` | The club logo original, added by Frontend 3. Not served by the app | Source only                                             |

- The logo keeps its own colours (orange and navy). They are not interface colours.
- It was cut from a 1280 x 720 video. An SVG or large PNG would be sharper on high-density screens.
- Do not redraw or trace either logo. One exception (Project Leader, 29 Dec 2026): the tab icon, because no vector file exists. Replace `icon.svg` when the club has the original.
- **Tab icon in dark mode:** the navy part would disappear on a dark tab, so the SVG adds a white tile.
- The product name in interface text is **FinThropic**; the header shows the club name instead.
- **Open:** two marks still share the welcome page (FinThropic in the header, the club mark at the foot). The logo file spells it "Finthropic", next to "FinThropic" in text. Choose one identity and spelling.

### Floating logo

| Part           | Value                                            |
| -------------- | ------------------------------------------------ |
| Perspective    | 900 px                                           |
| Cycle          | 6 s, ease in and out, endless                    |
| Movement       | from 10 px below to 14 px above rest             |
| Tilt           | Y from -13 to 13 degrees, X from 5 to -3 degrees |
| Thickness      | five darker copies (62% brightness), 3 px apart  |
| Ground shadow  | shrinks to 76% and fades as the logo rises       |
| Reduced motion | no movement; a slight fixed tilt keeps the depth |

## No background word

**No large "FINTHROPIC" watermark** behind a page. With it gone, the gold-on-white rule has no exception.

## Shapes on the welcome page

- **Pills** (fully round) for buttons and tags on the welcome page; other screens keep the 10 px radius.

## React Bits components (welcome page)

From [reactbits.dev](https://reactbits.dev), copied into `web/src/common/ui/`, or into the package of the one page that uses them. Licence: MIT + Commons Clause (`THIRD_PARTY_NOTICES.md`). It adds no package.

**Effects of the welcome page** (`Welcome/sub-components/effects/`), all in WebGL 2 and linked without blocking the page (`whenLinked.ts`):

| Component            | Where                                                       |
| -------------------- | ----------------------------------------------------------- |
| `PrismaticBurst.tsx` | The rays behind the film of the chat and on the last screen |
| `ElectricBorder.tsx` | The edge of the film of the chat                            |
| `Lightning.tsx`      | The storm of the first screen                               |

**Specular Button** (`SpecularButton.tsx`): the gold Sign in buttons of the welcome page.

| Setting        | Value                                                                                                     |
| -------------- | --------------------------------------------------------------------------------------------------------- |
| Body           | solid navy `#020D65`, white text and icons, pill, no shadow. On the dark welcome page: gold with ink text |
| Rim light      | gold `#E4B550`; resting edge `#4A5290`                                                                    |
| Light          | brighter near the pointer; 0.65 at rest, 1.2 intensity, 1.6 px; never spins by itself                     |
| Size           | 48 px high (on the welcome page: Sign in, on the first screen and at the end)                             |
| Focus          | 2 px ink outline                                                                                          |
| Reduced motion | the light does not follow the pointer                                                                     |
| No WebGL 2     | plain navy button                                                                                         |

A Spotlight Card was used for a hero information card and removed with it. The button light is a gradient effect. On chat screens, an animated component needs the measurements of ADR 0021 before it is added (Prompt Bar and Thought Line have them).

- Cards of the welcome page: 32 px radius.

## Dark mode

Part of "Appearance" below (Frontend 3). It covers the chat and admin pages; the welcome, sign-in and privacy notice pages stay light, and the logo video is only shown with them. The Project Leader accepted dark mode and the theme colours on 2 December 2026 (ADR 0021).

## Appearance

A signed-in person chooses it in Settings. It is **saved in the browser** (not on the account), so people sharing a browser share it. `<AppearanceScope />` puts it on `<html>` on pages that follow it (`/chat` and `/admin`), and removes it on leaving. `public/brand/appearance-gate.js` applies it before the first paint. The colours are in `globals.css`.

| Token               | Light             | Dark                                        | Used for                          |
| ------------------- | ----------------- | ------------------------------------------- | --------------------------------- |
| `surface`           | #FFFFFF           | #1A1A1A                                     | page, panels, dialogs             |
| `ink` / `ink-muted` | #171717 / #525252 | #E6E6E6 / #B0B0B0                           | text                              |
| `on-gold`           | #171717           | #171717                                     | text on the "gold" surfaces       |
| `on-navy`           | #FFFFFF           | #FFFFFF                                     | text on buttons                   |
| `danger`            | #B91C1C           | #F87171                                     | error text and borders            |
| neutral 50 to 500   | Tailwind          | #202020, #282828, #333333, #444444, #868686 | hovers, dividers, control borders |

| Theme colour   | "Gold" surfaces | Buttons, light | Buttons, dark |
| -------------- | --------------- | -------------- | ------------- |
| Club (default) | #E4B550         | #020D65        | #4355C9       |
| Ocean          | #A5D8F3         | #075985        | #0369A1       |
| Forest         | #B7E4C7         | #14532D        | #15803D       |
| Plum           | #E9D5FF         | #581C87        | #8B3FD1       |

- **Toasts:** a dark card in both modes (#171717, and #333333 with a grey edge in dark mode), with white text. They must not use `ink`, which turns light in dark mode.
- **Logo:** it has dark parts, so in dark mode it sits on a small white tile.
- **Dark mode is softened (Frontend 3):** the page is a deep grey, between near-black and mid grey, and every "gold" and button colour is shown at **85%, mixed with the page colour**, so it does not dazzle. The table gives the colour before mixing. Text on them stays at full strength.
- In chat code use these tokens, never `bg-white` or `text-white` on a button.
- The three other theme colours are an exception to the club's three colours, only when a person chooses them. The default stays the club's.
- **Corners, Square:** radii become small, pill buttons and fields too; round pictures stay round.
- **Text size, Large:** the root size becomes 112.5%.
- **Not measured yet:** contrast of these colours in the browser.

## Tokens in code

Defined in `web/src/app/globals.css`. Use these Tailwind classes; do not type colour values in components.

| Token     | CSS variable         | Example classes                                   |
| --------- | -------------------- | ------------------------------------------------- |
| Gold      | `--color-brand-gold` | `bg-brand-gold`, `text-brand-gold` (on navy only) |
| Navy      | `--color-brand-navy` | `bg-brand-navy`                                   |
| Ink       | `--color-ink`        | `text-ink`, `outline-ink`                         |
| Ink muted | `--color-ink-muted`  | `text-ink-muted`                                  |

White uses Tailwind's `bg-white`. Add the other supporting colours as tokens when the first screen needs them.

The tokens are **additive**: the shadcn variables (`--primary`, `--card` and the rest) are unchanged, so existing screens look the same. Moving shadcn to this theme is a later, app-wide change that touches shared UI (Frontend 2's folder).

## Approval

Two existing rules affect this theme:

- #210 and #211 require wireframes in **greyscale with no brand colours**. Wireframes stay greyscale; the theme is applied to the built screens.
- ADR 0006 left the theme decision open (PBI-046.1, revisit with PBI-043). ADR 0021 (accepted 2 December 2026) allows dark mode and the four theme colours; the brand colours themselves still need the agreement below.

Get the Project Leader's agreement before a pull request applies this theme. A lasting theme decision may need an ADR.

## Open decisions

| Question                                                  | Current default                                  |
| --------------------------------------------------------- | ------------------------------------------------ |
| Text colour: ink or navy?                                 | Ink, which keeps navy for buttons only           |
| Large gold cards: solid or a pale tint?                   | Solid `#E4B550`; long content stays on white     |
| Navy for links, selected items, focus?                    | No: buttons only                                 |
| Style direction                                           | Clean and minimal                                |
| One identity: club mark or FinThropic mark; spelling      | FinThropic logo in the hero, club mark elsewhere |
| A vector or large FinThropic logo                         | PNG cut from the video                           |
| A pause control for the floating logo of the sign-in page | None; it stops for reduced motion only           |

## Sling Button (sign-in page only)

Adapted from React Bits (`components/auth/SignIn/sub-components/SlingButton.tsx`); no added package.

| Part           | Value                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------ |
| Pad            | 64 px circle, navy `#020D65`, white icon                                                               |
| Ring around it | pale gold `#F6EAD0`; a gold arc grows as you pull                                                      |
| Bands          | `#4A5290`, turning gold                                                                                |
| Pull           | arms at 44 px, never past 120 px, springs back; gold dots fly the other way                            |
| Arrow          | points right at rest; while pulled, turns to point at the middle of the ring, then eases back (360 ms) |
| Words under it | "Sign in" only                                                                                         |
| Use            | click, tap or Enter submits as usual; pull and release also submits                                    |
| Reduced motion | no dots, no spring; the pad returns at once                                                            |
| Focus          | 2 px ink outline outside the ring                                                                      |

The welcome page keeps the Specular Button.

## Sign-in progress logo

| Part           | Value                                                                                                                                        |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Empty          | the logo as a black silhouette at 10% (depth layers 3%)                                                                                      |
| Fill           | full colour rising from the bottom: 0%, 50%, 100% of the logo's height                                                                       |
| Level          | eases to its new height in about 1.4 s; instant with reduced motion                                                                          |
| Surface        | two waves moving against each other, 1.8% of the height when calm and up to 3.6% while rising; a second wave at 45% opacity sits 1.4% higher |
| Flow           | pale wave-shaped bands (white, 28%) drift sideways every 3.6 s inside the colour, also when full                                             |
| Reduced motion | flat surface, no drifting bands                                                                                                              |
| Width          | 10 rem on phones, 14 rem from 640 px, 28 rem from 1024 px, 36 rem from 1280 px                                                               |

The welcome logo has no empty state.

## Buttons on the privacy notice

**Accept** is the navy Specular Button. **Decline** is its secondary look: white body, ink text, grey `#737373` edge, same gold light and size, so declining is as easy as accepting. **Here the specular light shows only on the button under the pointer** (Frontend 3): none at rest and none on a nearby button. At rest, Accept is plain navy and Decline is white with its grey edge. Elsewhere the light also glows at rest and reacts to a nearby pointer. The placeholder label is gold with ink text.

## Toasts (all pages)

Adapted from React Bits Swipe Toast (`common/ui/toast/`); no added package.

| Part      | Value                                                                                           |
| --------- | ----------------------------------------------------------------------------------------------- |
| Card      | ink `#171717`, white title, extra lines white at 75%, 12 px radius, soft shadow, 356 px wide    |
| Icons     | error `#FCA5A5`, information gold `#E4B550`, success `#86EFAC` (light tints, for the dark card) |
| Time line | 2 px gold, burning down; pauses with the timer                                                  |
| Motion    | slides up in 400 ms, down on close; reduced motion fades only                                   |

## Shared by the guest pages

The pieces used by both the welcome and sign-in pages live in `web/src/common/ui/brand/`: the glass header, the three-colour club name, the floating logo, the slide-in reveals (`brand.css`), the button look and the headline artwork.

**Form fields:** 48 px high, white, control border, 16 px text, ink focus outline; errors in the error colour under the field.

**Drop-down lists:** `Select` in `common/ui/data`, never the browser's own list. The closed field looks like the text fields, with a 16 px arrow inside the padding that turns when the list opens. The open list looks like the row menu, is as wide as its field, and marks the chosen option with a tick.

## Chat

- **White:** the page, the answers, the panels and the question box.
- **Gold, with ink text:** the question bubble, the open conversation, the source card, the "switched off" line and the chosen rating.
- **Cited passage in the source panel:** gold at 35% on the page, with full ink, and the text around it in ink muted, so the highlight is not told by colour alone. Pale because it can be a long passage; the solid gold stays with the source card above it.
- **Navy, buttons only:** send and stop, "New chat", and the citation chips. Chips have white text and a gold document icon, so they look pressable and differ from the gold question; a gold ring marks the open one.
- **Red:** the border and icon of an error note, and the Delete button in its dialog. Words and an icon go with it.
- **Code blocks:** neutral fill, 12 px radius. A quiet copy icon sits in the top-right corner, outside the scrolling part: muted ink, 44 px target, neutral hover, ink focus outline; a tick for 2 seconds after copying.
- **Prompt Bar** (React Bits, adapted): round white box, control border, ink outline when focused.
- **Thought Line** (React Bits, adapted): ink, no gold on white; with reduced motion nothing moves.
- **Admin menu:** the same marker, fading and resize handle as the chat history (shared code in `common/ui/sidebar`); the admin sidebar is 256 px to 384 px.
- **Sidebar resize handle:** a 12 px hit area on the sidebar's right edge with a resize pointer; a 2 px line shows on it, neutral 300 on hover and ink on focus or while dragging (150 ms, none with reduced motion). Dragged into the close zone, the sidebar fades to 40% opacity.
- **History list, open conversation:** the gold surface slides to the conversation just opened (200 ms, ease out); its title is semibold. While it is open, the other rows are ink muted at 80% opacity (about 4.6:1 on white, light mode) and come back to full ink on hover or focus. Opening a conversation fades it in from 4 px below (200 ms). With reduced motion nothing slides or fades.
- **Filters above a list:** `Filters` in `common/ui/data`, on Documents, Accounts and Audit log. From 640 px every field shows. Below it only the search shows, with a "Filters" button beside it that opens the rest; the button says how many are set, such as "Filters (2)".
- **Row menu in the history list:** one "…" button with Rename and Delete. With a mouse it shows on the row that is pointed at or holds the keyboard focus, so a title has the full width at rest; on touch it always shows.
- **Audit tags:** a pill with an icon. Action tags mix their colour into the card: fill 14% colour on the surface, border 35%, text 55% colour with 45% ink (6:1 or more on every hue, light and dark): upload green `#16A34A`, delete document and deactivate the error red, create account blue `#2563EB`, role change purple `#9333EA`, reactivated teal `#0D9488`; level change is the gold surface with ink text (9.41:1). Role tags: Admin ink fill with surface text, EBMB gold with ink text, Member a neutral 500 outline with muted ink, System a dashed outline. These hues are used on the audit log only; navy stays for buttons.
- **Audit line list (React Bits Line Sidebar, adapted):** a 1 px marker line before each event, neutral 500 at rest, ink (red for removing a document or deactivating an account) at full effect, drawn 60% to 100% of its length; the time in mono type, ink muted. Each event is a card: surface fill, a 1 px neutral 200 border (it keeps the card visible in dark mode, where a shadow barely shows) and a soft shadow, `0 1px 4px -2px` at 10% black at rest, `0 6px 14px -2px` at 20% at full effect. This is an exception to "no shadows on cards", agreed for the audit log only. Cards near the pointer shift right by 8 px (6 px on phones), within 90 px of the pointer, easing over about 110 ms. No gold text; no easing with reduced motion. Day headings are small, bold, muted ink.
- **Upload pills:** the drop pill is a stadium with a 2 px dashed control border (solid ink while a file is over it); the send pill is navy, with a green fill, a surface-coloured file chip riding half above it, a 400 to 600 ms ease for the width and the green, and 6 small green bubbles that rise 2.8 rem and fade over 1.1 s. All of it stops with reduced motion (plain CSS, `up-` prefix in `upload-pill.css`).
- **Answer tables:** divider border, no fill. "Copy as CSV" under them is a quiet text button: muted ink with a copy icon, neutral hover, ink focus outline; no gold or navy, since it is not a main action.
- **Answer fade-in:** only while an answer is streaming (an answer that arrives whole appears whole, with no fade or delay), each new block goes from 0 to full opacity in 900 ms, ease out, with nothing else changing (taken from T3 Code, which uses 600 ms; `.chat-markdown[data-streaming]` in `globals.css`). None with reduced motion.
