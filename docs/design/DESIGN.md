# FinThropic design

Version 1.63, 4 December 2026. Layouts, components, pages and behaviour. Colours, type and spacing values are in [THEME.md](THEME.md).

This document guides design. It does not replace the project's sources of truth: issues and acceptance criteria, `docs/ENDPOINTS.md`, `docs/MODELS.md`, `docs/ARCHITECTURE.md` and `docs/CODING_STANDARD.md`. If they differ, follow them and fix this file.

## Principles

1. **Show where answers come from.** A citation is always visible and easy to open.
2. **Be honest about limits.** "Not found in the documents", "service unavailable" and "access refused" are different states with different messages.
3. **Calm and readable.** One main action per view. Long content sits on white.
4. **Never leak.** A refused or deleted source shows no document name, page or text.
5. **Plain words.** Say what happened and what to do next.

## Access

| Who | Can open | After sign-in |
| --- | --- | --- |
| Guest | Welcome, sign-in, forgot password, set password | |
| Member, EBMB | Consent, chat | Chat |
| Admin | Admin pages | Admin area |

- **Guests cannot chat.** There is no guest chat, free trial or sign-up button. Accounts are created by an Admin.
- Chat needs a signed-in, active account that has accepted the privacy notice.
- **Open:** whether an Admin can open the chat page. Do not add a "Chat" link to admin navigation until this is decided.
- The server decides access. Hiding a link is not protection.

## Pages

Screen numbers are those of #209. Paths marked * are proposals.

| #209 | Page | Path | Issue | Wireframe source (1 December) |
| --- | --- | --- | --- | --- |
| 1 | Welcome | `/` | #211, PBI-043 | none found; built from this file |
| 2 | Sign-in | `/sign-in` | #211 | Claude Design |
| 3 | Privacy notice and consent | `/consent` | #211 | Claude Design |
| 4 | Chat | `/chat` | #210 | none (PR #247 closed, not merged) |
| 7 | Admin documents | `/admin/documents` | #211 | none found |
| 8 | Batch upload | `/admin/upload` | #211 | none found |
| 9 | Accounts | `/admin/accounts` | #211 | Claude Design |
| 10 | Audit log | `/admin/audit` | #211 | Claude Design |
| 11 | Unanswered questions | `/admin/unanswered` | #211 | none found |
| 12 | Roster import | `/admin/accounts/import` | #211 | none found |
| 14 | Page not found | any unknown path | #210 | none (PR #247 closed, not merged) |
| 15 | No access | member opens `/admin` | #210 | none (PR #247 closed, not merged) |
| 16 | Session expired (page or dialog) | | #210 | none (PR #247 closed, not merged) |
| 17 | Something went wrong | | #210 | none (PR #247 closed, not merged) |
| extra | Forgot password | `/forgot-password` | #238 | not verified |
| extra | Set password (reset and invitation links) | `/set-password` | #238 | not verified |

Not pages:

| #209 | Item | Issue | Wireframe source |
| --- | --- | --- | --- |
| 5 | Citation source panel | #210 | none (PR #247 closed, not merged) |
| 6 | Chat history list | #210 | none (PR #247 closed, not merged) |
| 13 | App shell | #210 | none (PR #247 closed, not merged) |

PR #247 had changes requested and was closed on 1 December without being merged, so it is not a wireframe source. Claude Design coverage comes from a comment on #209; only the sign-in frame was viewed. "Wireframe source" does not mean approved.

There is no admin dashboard page in the screen list. The admin module plans dashboard numbers; do not design that page until it is confirmed.

## States for every screen

| Page or panel | States |
| --- | --- |
| Sign-in | empty, loading, wrong details, too many attempts, deactivated account |
| Consent | first sign-in gate, accept, decline |
| Forgot password | form, same reply for any email, too many attempts |
| Set password | form, expired or invalid link |
| Chat | new, waiting, cited answer, Markdown with wide table, not available, service error, streaming, broken stream with retry, switched off, rated |
| Citation panel | PDF page, DOCX section, XLSX sheet and row, CSV row, access refused or source gone |
| History | list, reopen, delete with confirm, empty |
| Admin documents | list with level, status, owner and error; search; reclassify; delete with confirm; retry; current and archived versions |
| Batch upload | queued, indexing, ready, failed, retry, duplicate, refused file |
| Accounts | list, search and filters, create, change role, deactivate with confirm, reactivate, resend invitation |
| Roster import | choose file (.xlsx or .csv), preview, saved rows, invalid rows |
| Audit log | list, filters, empty |

Also design loading, empty and error states wherever a page fetches data.

**Open:** sign-in asks for a "deactivated account" state, while PBI-042 AC2 requires one generic error for a wrong password or unknown email. Agree when the deactivated message may appear.

## Layout

| Width | Role | Behaviour |
| --- | --- | --- |
| 360 px | required | One column. No horizontal page scroll. Panels become full screen. |
| 768 px | required for chat (#118) | The answer and cited passage stay readable. Chat checked on 4 December 2026. |
| 1280 px | required | Side-by-side layouts. Content stays within a maximum width. |

- **Welcome:** a short scrolling page: hero, then About (see its specification).
- **Other guest pages:** one focused column or split, no navigation menu.
- **Member shell:** header with the name FinThropic, history and sign-out. Chat is the main area.
- **Citation panel:** beside the chat on desktop, full screen on phone. **Default:** side panel from 1024 px, overlay below (#210 recommends it; checked at 768 px in #118).
- **Admin shell:** side navigation from 1024 px, a menu below. **Default:** separate routes, with `/admin` opening Documents (the Project Leader decides).
- **Admin tables on phones:** rows become stacked cards. A wide table that must stay a table scrolls inside its own box, never the page.

## Components

Use shadcn/ui (`base-nova`) from `web/src/common/ui/` (ADR 0006). To change one for a single screen, wrap it or pass classes inside the package. Do not edit `common/ui` for one screen.

| Element | Style |
| --- | --- |
| Primary button | Navy fill, white text. One per view or form |
| Welcome page buttons | React Bits Specular Button. Sign in stays a real link |
| Secondary button | White fill, ink text, control border |
| Destructive button | Error fill, white text, always followed by a confirm dialog |
| Link | Ink, underlined |
| Card or panel | Gold fill with ink text for short content; white with a divider border for long content |
| Citation chip | Navy button, white text, gold document icon: `[1] document name, page 3`. A gold ring while its source is open |
| Selected navigation item | Gold fill, ink text, plus `aria-current` |
| Input | White, control border, visible label above. A placeholder is never the label |
| Table | White, divider lines, ink text |
| Status badge | Icon and word together: Uploading, Processing, Ready, Failed; Active, Deactivated |
| Access level badge | Word: Member or EBMB |
| Message after an action | **Swipe Toast** (every page): see "Toasts" below |
| Field in error | Red border, with a description for screen readers, and the focus moves to it; the words are in a toast |
| Lasting page state | In the page, where it belongs: empty lists, "not available" answers, refused sources, loading |
| Dialog and sheet | White, with shadow; focus stays inside and returns on close |

## Toasts

**Every message that reports the result of an action uses the Swipe Toast, on every page** (Frontend 3). Use `toast.show()` from `web/src/common/ui/toast/toastStore.ts`; the one `<Toaster />` is in the root layout. Do not build another alert box.

| Rule | Behaviour |
| --- | --- |
| Where | bottom right; **on phones (below 640 px) just below the top bar**, 64 px down, clear of the bar's buttons, the question box and the form buttons |
| Tones | `error` (announced at once), `info` and `success` (announced politely); each has its own icon |
| Time | `duration` in ms, with a burning gold line; 0 stays until closed |
| Closing | close button, swipe or flick towards the near edge (down; up on phones), Escape; pauses on hover, focus and a hidden tab |
| Colour | the same dark card in light and dark mode |
| Across a reload | a message for the sign-in page is kept in session storage (`utils/signInNotice.ts`), because opening that page empties memory |
| Same `id` | replaces the toast on screen and restarts its time |
| Not for | lasting states (see Components), or anything the person must act on later |

**Open:** a toast that disappears by itself can be missed. Anything important should stay (`duration: 0`).

## Answers and citations

- Citation numbers `[n]` in the text match the chips below the answer.
- The chip names the place by file type: page (PDF), section (DOCX), sheet and row (XLSX), row (CSV).
- The current API contract carries only `page`. Section, sheet and row come with later work; mark such frames as later.
- The "not available" reply is not an error and has no citations.
- A service error never uses the "not found in the documents" wording.
- A refused or deleted source shows only that it is unavailable.
- Answers render through the safe Markdown component. Never raw HTML.

## Error and status messages

| Case | The screen should say |
| --- | --- |
| Wrong sign-in details | One message that does not say whether the email exists |
| Too many attempts | Wait and try again, with the time if known |
| Service unavailable | The assistant cannot answer right now; try again |
| Unexpected error | Something went wrong; show the request id so the member can quote it |
| Session expired | Sign in again |
| No access | This account cannot open this page; offer a way back |

The server sends short error codes (`docs/ENDPOINTS.md`); the screen chooses the words. Final texts for sign-in and password screens come from the approved wireframe specification.

## Writing

- Sentence case, plain verbs, no filler.
- A button says what it does: "Sign in", "Upload files", "Delete document". Keep the same word through the whole flow.
- Errors say what happened and what to do. No apology, no stack trace.
- No lorem ipsum. Use realistic, made-up content. The repository is public: no real document text, names or emails.
- Wireframes show English and Vietnamese. The welcome page is English only (PBI-043 AC1).

## Accessibility

- Contrast follows [THEME.md](THEME.md); normal text at least 4.5:1, control borders and focus at least 3:1.
- Everything works with a keyboard, in a logical focus order, with a visible focus outline.
- One `h1` per page, with landmarks (`header`, `main`, `nav`).
- Form errors are linked to their fields and announced.
- New chat answers and upload status changes are announced politely.
- Colour is never the only signal.
- Touch targets are at least 44 px.
- Respect `prefers-reduced-motion`.

## Page specifications

### Welcome, `/`

Source: PBI-043 in the club's backlog document (Role: Frontend 2, Priority: Should, 4 h). #209 plans it for Sprint 8. The backlog and #211 name different people for the work: confirm before opening a pull request.

**Purpose:** a visitor understands what FinThropic is without being able to use it.

| Rule | Requirement |
| --- | --- |
| AC1 | A signed-out visitor sees a one-screen introduction **in English** with a **Sign in** button and **no club content**: no document name, no sample answer |
| AC2 | A signed-in Member or EBMB goes to the chat; an Admin to the admin area |
| AC3 | No horizontal scroll at 360 px; Lighthouse accessibility score at least 90 |

**Direction (Frontend 3, 1 December):** a landing page based on the "Lumora" studio reference, with a logo in place of the person in the centre of the hero. We take its layout and motion, and keep our theme and facts.

**Conflict with AC1:** the page is a hero and About, so it still scrolls past one screen. **Open:** agree this with the Project Leader, or ship only the hero.

**Sections, in order**

| Section | Content |
| --- | --- |
| Header | **Clear glass bar, no gold** (THEME.md): the mark and the three-colour "RMIT Vietnam FinTech Club" on the left; date and time on the right, at every width (second row, right aligned, if too narrow). **No tab bar and no Sign in button** |
| Hero | Two columns from 1024 px. Left: headline in three lines in the Masked Heading style, "Ask FinThropic / Get answers / From justify sources" (colours in THEME.md; **open:** confirm the wording of the third line), and **the page's only Sign in button** (React Bits Specular Button). Right: **a large FinThropic logo, floating in 3D**. No information card beside it. **No introduction paragraph**; About explains the product. Bottom: status bar, "For club members" on the left and "English and Vietnamese" on the right, at every width. No "Scroll to explore" link. **No background word** |
| About | **On the gold block** (rounded top): one large statement revealed word by word, and who gets an account. The only section after the hero; it closes the page. No footer |

**Removed (Frontend 3, 1 December):** the header tabs, "What you can rely on", "From question to source" ("How it works") with the hero button that led to it, the Ask, Read, Check band, and both background watermarks. Later the same day: the file types list, the server status badge and the gold footer ("Have a question about the club?"), whose gold moved behind About. Do not add them back without a new decision.

On phones and tablets the hero stacks: logo, then headline and button.

**Hero reveal:** moving the pointer paints a gold layer along a soft trail, showing the logo in white. The white copy follows the floating logo. It is decoration: nothing depends on it. Hero text is ink only, because gold can pass under it.

**Open:** the floating logo moves without end. WCAG 2.2.2 asks for a way to pause motion that starts by itself and lasts over 5 seconds. Reduced-motion settings stop it, but there is no pause button.

**Address:** the welcome page is `/` only. No in-page `#` links or section anchors; a leftover `#...` from an old bookmark is removed on load. There is no "Skip to content" link, because the header has nothing to tab through. **Add one back if links or buttons return to the header.**

**Content rules**

- Only facts about FinThropic. **No invented numbers, ratings, partners, projects or testimonials.**
- No sample question, answer, citation or document name (AC1).
- No sign-up, contact form or link to a page that does not exist.
- The text describes the finished product. **Check every claim against what is built before launch.**

**Not taken from the reference:** its palette, Onest (no Vietnamese subset; the app keeps Geist), its viewport-scaled root font size (it affects the whole app and can stop browser text zoom), the Lenis library (a new dependency needs an ADR), the counting loader (the logo intro does this job), the menu overlay, the request form, and its portfolio and statistics sections.

To check a local server, use `/api/health`; the welcome page shows no status.

**Status:** layout built with the theme. AC2 is **not** built: it needs sessions (PBI-042). The AC3 Lighthouse score is not yet measured.

## Page specification: sign-in, `/sign-in`

Sources: #24 (PBI-042), #125, #127, and the sign-in frame of the team's Claude Design wireframe (not recorded as approved).

**Layout:** the clear glass header, whose club name links back to `/`. From 1024 px, two columns: the form card on the left and the large floating logo on the right. Below that, a small logo sits above the card. No pointer trail, so nothing passes behind the form.

**The logo is a progress bar** (unlike the welcome logo, which is always full colour). It floats as an empty pale silhouette. Colour **rises from the bottom, like a growing tree**, with a surface that **waves like water**:

| Fields finished | Logo |
| --- | --- |
| none | empty |
| one (normally the email) | half in colour |
| both | full colour |

A field is **finished** when its value is acceptable (a well-formed email; a non-empty password) and the person pauses for 0.7 s or leaves the field, or sends the form. Making a field unacceptable empties its half again. Each field is worth half, in either order. Full colour means the form is complete, **not that the sign-in succeeded**; after wrong details the password is cleared and the logo returns to half. The logo is decoration: nothing depends on it.

**Card** (white, divider edge, 32 px radius): Masked Heading "Use your group account" ("Use your" navy; Frontend 3's wording, no line under it), email, password with a show and hide control, **Sling Button** with "Sign in" under it (no other instruction text), and "Accounts are created by the club's Executive Board." **No register link.**

All messages below are toasts; there is no message box in the card.

| State | What the person sees | Fields |
| --- | --- | --- |
| Empty | the form | empty |
| Missing or malformed | "Enter an email like name@rmit.edu.vn." / "Enter your password." in one toast titled "Check your details" for **3 seconds**, or until a field changes. The red borders and the same words as screen reader descriptions stay until a field changes. Focus goes to the first field in error | kept |
| Loading | spinner on the pad, "Signing in…" under it and announced politely, button disabled; fields read only | kept |
| Wrong details (400, 401) | "Email or password is wrong." The same for an unknown email | email kept, password cleared and focused |
| Too many attempts (429) | "Too many attempts. Try again in N minutes." from `Retry-After`; button disabled until then. Without the header: "…in a few minutes.", button usable | email kept, password cleared |
| Deactivated (403) | "This account is no longer active. If you think this is a mistake, contact a club admin." in an information toast | email kept, password cleared |
| Service down (anything else, or no answer) | "Sign-in isn't available right now. Try again in a minute." | both kept |

**Clearing messages:** changing either field removes field messages and server messages at once. The one exception is a timed "too many attempts" lock, whose message stays while the button is disabled. Only the missing or malformed toast also disappears after 3 seconds; the fields stay marked.

**Checked in #127:** a toast that disappears after 3 seconds can be missed with a screen reader or zoom. The error toast is announced at once (`role="alert"`) and focus moves to the first field in error, so a screen reader reads its label, "invalid" and the message. To keep the message findable after the toast goes, the red border, `aria-invalid` and the description stay on the field until a field changes. The toast itself keeps its 3 seconds and pauses on hover and focus.

Success: Member and EBMB go to `/chat`, Admin to `/admin`.

**Testing locally:** a temporary mock (`web/src/server/mock/`, see `docs/ENDPOINTS.md`) stands in for sign-in, sign-out, consent and the redirects between the pages. `/api/mock/reset` starts again.

**Not built:** "Forgot password?" (the wireframe shows it; `/forgot-password` is #238 and does not exist, so there is no link yet). The sign-in route itself (#107) does not exist, so **every real attempt currently shows "Sign-in isn't available"**. Redirecting signed-out visitors from `/chat` and `/admin` is #126.

**Open:**

- The request and response in `web/src/contracts/auth.dto.ts` are proposed; agree them with the owner of #107 and the Project Leader.
- `docs/ENDPOINTS.md` says a deactivated account gets 401; the wireframe expects 403 to show its own message. With 401 the person sees "Email or password is wrong." The server must send 403 only after a correct password.
- #125 asks for the shadcn `Button`; the page uses the Sling Button (Frontend 3's choice).

## Page specification: privacy notice, `/consent`

Sources: #19 (PBI-016), #108, #109, #211. Decline behaviour **approved by Frontend 3** on 1 December.

**When it appears:** after a successful sign-in, when the person has not accepted yet, before any other page of the app. Not after every sign-in. The server decides (#108, #126).

**For now, in mock mode only (Frontend 3): every sign-in shows the notice**, to test the screen. This is temporary and differs from the rule above: set `ASK_CONSENT_ON_EVERY_SIGN_IN` to false in `web/src/server/mock/handlers.ts` to change it back.

**Layout:** **no header** (Frontend 3); one white card centred on the page (672 px at most): Masked Heading "Privacy notice" ("Privacy" navy), one line of introduction, the notice in its own scrolling box, a line saying what declining does, then **Decline** and **Accept**. On phones the buttons stack with Accept on top.

**Text:** a **draft** in plain English (#109), under a gold "Draft, waiting for approval. This text may still change." label. Six short sections: what we store (account: name, email, role, status, semester, time of consent; conversations: questions, answers with their citations, titles, ratings; monitoring numbers per answer: outcome, retrieved chunk IDs and scores, tokens, cost, time taken), why, where it is processed (Vercel, Supabase, Gemini), how long (6 months, from #108 and #109; deleting a conversation deletes its messages), who can see it (the person their own conversations; Admins the account details and monitoring numbers, not questions or answers, as in `docs/MODELS.md`; the audit log; the technical team), and the person's choice. Every statement comes from the repository docs; what they do not settle is listed for the approver at the top of `ConsentNotice/noticeContent.ts`. Reading lines are at most 70 characters. **Do not launch before the Head of Technology approves the draft**: the approver's change sets `NOTICE_IS_DRAFT` to false, which removes the label. Vietnamese only if asked.

| Action or result | What happens |
| --- | --- |
| Accept | "Saving…", both buttons disabled; once saved, **an Admin goes to `/admin`, everyone else to `/chat`**, with a fresh page load |
| Accept cannot be saved | stays on the notice; an error toast that stays; buttons usable again |
| Accept with an ended session (401) | to `/sign-in`, with "Your session has ended. Sign in again." |
| **Decline** | "Signing out…"; **signs out and returns to `/sign-in`; the person does not get in**. Toast: "You need to accept the privacy notice to use FinThropic." |
| Decline when sign-out fails | still returns to `/sign-in`; the toast also says sign-out was not confirmed |

The decline toast stays until closed or a sign-in field changes. Signing in again shows the notice again.

**Not built:** the real consent route (#108) and sign-out (#107). Locally the temporary mock saves the acceptance in a signed cookie until the browser closes or `/api/mock/reset` is opened; with the mock off, Accept shows the save error.

**Open:** route paths and responses (`contracts/accounts.dto.ts`, `contracts/auth.dto.ts`) are proposed. `docs/ARCHITECTURE.md` names Frontend 2 for this page; #109 names Frontend 3.

## Wireframe rules (#210 and #211)

- Greyscale, no brand colours; shadcn/ui kit components, or each element named after its shadcn component.
- A 360 px and a 1280 px frame for every state.
- A note per element: what it does, the route or contract that fills it, the PBI that builds it.
- Keyboard focus order and every error message on the frame.
- The issues name Figma. The Project Leader accepted Claude Design for four screens and warned that those files must move before 14 December.

Built screens must match the approved wireframe at 360 px and 1280 px. A difference, including the theme colours, is agreed in the pull request.

### Chat, `/chat`

Source: #210 items 1 to 3 and the member part of item 4; #70, #71, #118. Wireframes: none approved (PR #247 was closed without being merged; its states and some wording were used). Member and EBMB only.

**Layout:** the page fills the screen; only the conversation, the history list and the source scroll, and the question box stays at the bottom.

| Width | History | Source panel |
| --- | --- | --- |
| from 1024 px | sidebar, 288 px; its right edge drags it wider, up to 448 px | beside the chat, 352 px (416 px from 1280 px) |
| below 640 px | full-screen drawer from "History" | full screen |
| 640 to 1023 px | 320 px drawer | 448 px sheet over the chat |

This answers the #210 open point with its recommendation (overlay below 1024 px). **Checked (#118)** at 360 by 740, 768 by 1024 and 1280 by 800: no page scrolls sideways in any state (wide table, long words, source open, history drawer, delete question, profile menu, settings), and every action works. Focus never falls to the page: closing the drawer by choosing or deleting a conversation returns it to "Open sidebar"; Retry moves it to the conversation, not the question box, so a phone keyboard does not open; a rated answer keeps it on the thumb pressed, and "Delete" keeps it while the delete runs. The inline `[n]` markers are smaller than 44 px, as text links in a sentence may be; the chip below the answer is the full-size way to open the same source.

- **Left sidebar, like Claude's web app (Frontend 3):** there is no header across the page.
  - **Resizing (from 1024 px):** the right edge of the open sidebar is a handle ("Resize sidebar", a vertical separator) to show more of long titles: drag it, or focus it and use the arrow keys (16 px a step; Home and End for the narrowest and widest). 288 px to 448 px, so it never takes over the page. Dragged well past the narrowest (the edge left of 160 px), the sidebar fades to 40% as a warning, and letting go there closes it, as the close button does (the focus moves to "Open sidebar"; it reopens at 288 px). Dragging back before letting go cancels. The arrow keys never close it. A double click goes back to 288 px. The width lasts until the page is reloaded. Phones and tablets keep the drawer.
  - **Open (from 1024 px, 288 px wide):** logo and "FinThropic" with a close button at the top; "New chat", search and history in the middle; the profile button at the bottom.
  - **Closed:** a 64 px strip with "Open sidebar", "New chat" and the avatar. **No logo.** It starts open, and the choice lasts until the page is reloaded.
  - **Below 1024 px:** a slim top bar with "Open sidebar" and "New chat", without the logo. The sidebar opens as a drawer with the same content.
  - A failed sign-out keeps the person on the page and says so.
- **Deleting from the drawer:** the question opens nested in it. Focus returns to the button that asked, or to "New chat" when its row is gone.
- **Profile button, like Claude's web app (Frontend 3):** avatar, name and role at the bottom of the sidebar (the avatar alone when closed). It opens a menu with the email, **Settings** and **Sign out**. The avatar is the person's photo, or their initials without one.
- **Settings dialog:** full screen below 640 px; otherwise 704 px wide with the tabs on the left.
  - **Profile photo (member and Admin):** at the top of the Account tab, "Upload photo" or "Change photo", and "Remove photo". Choosing a file saves it at once. JPG, PNG or WebP up to 5 MB; no SVG. The browser keeps the centre square, makes it 256 px and re-saves it as JPEG, which drops hidden details such as where it was taken. It shows on the profile button; lists of accounts do not show it.
  - **Account:** the person may change the **display name** and the **password** (at least 8 characters, typed twice, different from the current one). **Email and role are read-only:** an Admin manages them. Problems follow the field rule: red border, with the words in a toast. Closing the dialog forgets what was typed. Status and semester are not shown.
  - **Appearance:** Mode (Light, Dark, System), Theme colour (Club, Ocean, Forest, Plum), Corners (Rounded, Square), Text size (Default, Large), and "Reset to default". Changes apply at once. See THEME.md, "Appearance".
- **Question box:** React Bits **Prompt Bar**, white with a control border, round navy send button whose arrow becomes a stop square. No keyboard hint under the field (Frontend 3). Enter sends; Shift and Enter adds a line; Enter does nothing while an input method is composing. At most 1000 characters, with a counter from 800. An empty question sends nothing. Its sources, commands, model and effort pickers, attachments and dictation are removed: FinThropic has none of them. Its label is for screen readers only.
- **Waiting:** React Bits **Thought Line**, "Searching club documents…" with a pulsing sparkle, shimmer and timer; "Writing the answer…" while streaming; afterwards a quiet "Answered in 2.4s" ("Searched for" when nothing was found). No list of thinking steps: the server reports none.
- **Question:** gold bubble on the right. **Answer:** plain text on white.

| State | What the screen shows |
| --- | --- |
| New chat | "Ask a question about your club documents.", that answers come only from them, and a Vietnamese line |
| Waiting | Thought Line; the send button stops the request |
| Cited answer | `[n]` markers in the text and navy chips with a document icon, `[n] document name, page` (or section, sheet and row, row) |
| Markdown, wide table | the table scrolls inside its own box, never the page; under it a quiet "Copy as CSV" button copies the cells as shown (header row first, markers as `[n]`), with a success or error toast. A cell that starts with `=`, `+`, `-` or `@` (and is not a plain number) gets a `'` in front in the copied CSV, so a spreadsheet does not run it as a formula |
| Not available | grey note with the reply and "Try rephrasing your question or contact a club administrator."; no chips |
| Service error | red-bordered note, "The assistant cannot answer right now. Try again.", request id, Retry; never the not-found wording |
| Too many questions | the wait time if known, Retry |
| Streaming | the text so far under the Thought Line |
| Broken stream | the partial text, "The connection was interrupted. This answer is incomplete.", Retry. The wireframe says the partial answer is saved; it is not, so the screen does not say so |
| Stopped | "You stopped this answer.", Retry |
| Switched off (404) | a note, a gold line above the box, and the box disabled |
| Rated | thumbs up or down, then gold on the choice and "Feedback submitted" |
| Fade in | an answer fades in block by block (paragraph, list, code block, table), each block taking 900 ms and changing only its opacity: the effect T3 Code uses (there it takes 600 ms), copied with its licence (THIRD_PARTY_NOTICES.md). A streamed answer fades each new block as it arrives. One that arrives in one piece is shown a block at a time, 120 to 250 ms apart and never more than 3 seconds in all; the sources and the thumbs and copy buttons appear when it is done. A reopened conversation, a block already shown, and reduced motion show no fade. The conversation follows the new text while the reader is at the bottom |
| Code block | scrolls sideways in its own box; a copy icon ("Copy code") in its top-right corner copies only that code, with a tick for 2 seconds and the toast "Code copied."; without clipboard access an error toast asks to select and copy instead |
| Copied | a copy button before the thumbs ("Copy answer") puts the answer's Markdown on the clipboard, with a "Sources:" list under it so the [n] markers still make sense when pasted; the icon becomes a tick for 2 seconds and a toast says "Answer copied." Without clipboard access, an error toast asks to select and copy the text instead |
| Session ended (401) | to `/sign-in` with "Your session has ended. Sign in again." |

**Source panel:** gold card with the document name, file type and place; the cited passage below. PDF page, DOCX section, XLSX sheet and row, CSV row. Refused or deleted: only "Access unavailable". Every opening asks the server again. Escape closes it, and focus returns to the chip.

**History:** navy "New chat", search by title, newest first, the open one gold. Opening another conversation slides the gold to it, and while one is open the others are dimmed (values in THEME.md, "Chat"); the conversation fades in. "New chat" removes the gold and the dimming. Each row has an edit button (pencil, "Rename conversation: <title>") beside Delete: the row itself becomes the field, with no box of its own: the title stays in place at the same size and weight with the date under it, the row keeps its height and colour, and only a 2 px ink outline around the row shows it is being edited. The text starts selected; Enter or leaving the field saves, Escape cancels, and an empty or unchanged title changes nothing. Enter and Escape give the focus back to the edit button. The result is a toast: "Conversation renamed." or "We could not rename the conversation. Try again." (the old title stays). Delete asks first ("Delete conversation?", Cancel, red Delete). Empty: "No conversations yet", "Start a new chat to see it here."

**Not final:** only `POST /api/chat` exists, and it neither streams nor keeps history. Streaming, citation places other than PDF pages, history, sources and ratings run on the local mock with **proposed** contracts (see `docs/ENDPOINTS.md`). The Markdown renderer is a small stand-in until PBI-011 (#90). The dialogs use Base UI directly, not shadcn's dialog.

### Admin area, `/admin`

Source: #211 items 4 and 5, #210 item 4 (admin navigation), #136 to #138, #130, #135, #237, PBI-021, 022 and 031. There is **no approved wireframe**: #211 asks for greyscale Figma frames, and these screens were built in code first (Frontend 3). Admin only.

**Open point of #211, tabs or routes. Proposal: separate routes with a side navigation.** Each screen has its own link to share, the back button returns to the last screen, and each route can be guarded and loaded on its own. `/admin` opens Documents. The Project Leader decides. (The two checks in "judge by" have not been tried in a browser yet.)

**Shell:** like the member sidebar. 256 px with the logo and an "Admin" tag, the five links (the current one on a gold marker with `aria-current`) and the profile button. It behaves like the chat sidebar too: the gold slides to the page just opened and the other links fade back (full ink on hover or focus); its right edge drags from 256 px up to 384 px, and dragged far to the left it fades and closes when let go. The closed icon strip keeps a plain gold current icon. Closed: a 64 px strip of icons without the logo. Below 1024 px: a slim bar and a drawer. No Chat link (open point). After signing in, and after accepting the notice, an Admin lands here.

**Shared rules:** one h1 and at most one navy primary action in the page header. Tables from 768 px, cards below. Row actions sit behind a "..." button; the item reached with the arrow keys has a ring as well as a fill. Deleting, deactivating, reactivating and changing access or role are confirmed first. Every list has loading, empty and error with "Try again"; results of actions are toasts. Status is an icon and a word.

| Screen | Route | What it has |
| --- | --- | --- |
| Documents | `/admin/documents` | search by name; filters for status, access level, and current or archived versions; name with version and what it replaces; access (EBMB is gold with a lock); status with the failure reason; owner and date. Change access, delete, Retry on failed files. Refreshes while a file is processing |
| Upload files | `/admin/upload` | **two pills.** The first, in place of the dashed drop zone, takes real files by drop or click: dragged over, it reaches up (it lifts and grows); dropped or chosen, a file icon drops into it and it gulps. The second is the upload button: once sending starts it shows "Uploading 42%" with a file icon riding on the edge of a green fill, and when the files have arrived it fills green and shrinks to "Uploaded" with a tick and a few bubbles. Progress is the share of files finished, with a slow creep toward 90% while waiting and a speed limit (about 2 seconds from empty to full), so a single file or the local mock, which sends nothing, still travels. If a file did not transfer it ends as "Sent with errors" in a red outline, not green. With reduced motion nothing flies or floats and the states change at once. Then: drop or choose; access level (**EBMB by default**); academic year or effective date (one is required); per file, an older version it replaces |
| Accounts | `/admin/accounts` | search by name or email; role and status filters; create (name, email, role); change role; deactivate; reactivate; resend invitation (only before the first sign-in). Nobody can change their own role or status |
| Import roster | `/admin/accounts/import` | choose a .csv; preview with New, Existing and Invalid counts and rows; create; saved result with the rows not created |
| Audit log | `/admin/audit` | filters for who, from and to (fields), and for **action** and **role** as rows of tags that look like the tags on the cards (each action in its colour with its icon; Admin, EBMB, Member and System as on the cards): press one to pick it, press it again to go back to all; the picked tag has an ink ring and the others fade; each button has a 44 px hit area and `aria-pressed`; "Clear filters" resets them all; read only; empty with and without filters. The events are a **line list** in the style of React Bits' Line Sidebar, not a table: a heading for each day (newest first), and under it each event as its own **card** (surface fill, thin border, a soft shadow) on a line, with a thin marker line on the left and the time in mono type. Each card has three levels that can be read at a glance: a **coloured tag for the action** with its icon (upload green, delete document red, level change gold, create account blue, role change purple, deactivate red, reactivated teal), a **role tag** at the top right of the card (Admin solid ink, EBMB gold, Member outlined, System dashed; none when the log does not know the role), kept away from the name, and below the action "By <name>" as plain text: a name has no colour and no weight, so it is not read as a role, and the target in a mono box. **An event on several things**, such as a batch upload, is one card: the count ("6 files") in medium weight, the first three names in mono boxes, and a button "Show all 6 (3 more)" that opens the whole list (it scrolls inside the card when long) and then reads "Show fewer"; the button has `aria-expanded`. The words are always there, so colour never carries the meaning alone. Near the pointer, cards glide a few pixels to the right, their shadow deepens and their line grows and darkens; it eases back when the pointer leaves, and with reduced motion it follows without easing. Touch has no such effect. Deleting a document and deactivating an account have a red line, and the action says it in words too. The pager under it is unchanged |
| Unanswered | `/admin/unanswered` | **only a notice that it waits for a decision; no data** |

**Recovering an upload:** if telling the server the files arrived fails, the batch is kept and "Try again" sends that again. Retry on a file that never arrived sends the file again, one retry at a time. Retry shows only after the first upload has finished, and the batch is marked as uploaded only when no file is still on its way.

**An ended session** (401) anywhere in the chat, history, source panel, settings or admin screens opens sign-in with "Your session has ended. Sign in again." Chat sends nothing unless the conversation on screen is open. A list whose current page loses its last row goes back to the last page with rows.

**Batch upload states:** Queued, Uploading, Indexing (the documents list calls the same status Processing), Ready, Failed with Retry, Duplicate (flagged, the first copy kept), Refused with the reason (type, over 20 MB, empty, already in the list, more than 20 files). The statuses are asked again every 1.5 s, and announced when the batch is sent and finished.

**Flows (#211 item 5):** upload a batch, watch it, retry the failed file; create an account, then deactivate it. Both run on the local mock.

**Not final:**
- Every admin route is a local mock with proposed shapes. No file content reaches the mock.
- The roster upload format is open; the mock reads CSV only, though PBI-031 also asks for .xlsx.
- **Unanswered questions needs a decision:** no issue or route defines it, and `docs/MODELS.md` lets Admins see monitoring numbers, not question text. There is no contract, route or data until the Project Leader decides, including what the privacy notice must say.
- Pages are guarded only by the local mock. The real check belongs in the `(admin)` layout (#126, #138).


## Changes

| Date | Change |
| --- | --- |
| 2026-12-01 | Version 1.0: access, page list, states, layout, components, writing, accessibility, welcome page |
| 2026-12-01 | Version 1.1: welcome page rebuilt as a landing page with the club logo in the hero |
| 2026-12-01 | Version 1.2: floating 3D FinThropic logo in the hero |
| 2026-12-01 | Version 1.3: header tabs, extra sections and watermarks removed; About is the only section after the hero |
| 2026-12-01 | Version 1.4: file types, status badge and footer removed; About sits on the gold block; "Scroll to explore" removed and "English and Vietnamese" moved to its place |
| 2026-12-01 | Version 1.5: header Sign in button is navy |
| 2026-12-01 | Version 1.6: Specular Button and Spotlight Card; header Sign in removed, date and time in its place; large three-colour club name |
| 2026-12-01 | Version 1.7: club name replaces "FinThropic" in the header; hero introduction removed |
| 2026-12-01 | Version 1.8: large club name removed from the hero; new headline |
| 2026-12-01 | Version 1.9: gold header bar |
| 2026-12-01 | Version 1.10: Masked Heading style for the headline |
| 2026-12-01 | Version 1.11: header is transparent |
| 2026-12-01 | Version 1.12: gold glass header |
| 2026-12-01 | Version 1.13: yellow hero card removed; larger floating logo |
| 2026-12-01 | Version 1.14: gold removed from the glass header |
| 2026-12-01 | Version 1.15: the address is `/` only; in-page links and anchors removed |
| 2026-12-01 | Version 1.16: sign-in page; brand pieces shared by the guest pages |
| 2026-12-01 | Version 1.17: Sling Button on the sign-in page |
| 2026-12-01 | Version 1.18: hint under the sign-in button removed; format messages last 3 seconds; edits clear messages |
| 2026-12-01 | Version 1.19: the sign-in logo fills with colour as the fields are finished |
| 2026-12-01 | Version 1.20: the colour rises from the bottom with a water-wave surface and flowing bands |
| 2026-12-01 | Version 1.21: Swipe Toast for every message on the site |
| 2026-12-01 | Version 1.22: privacy notice page; Decline returns to sign-in without letting the person in |
| 2026-12-01 | Version 1.23: sign-in heading is "Use your group account" |
| 2026-12-01 | Version 1.24: temporary local mock for clicking through sign-in and consent |
| 2026-12-01 | Version 1.25: no header on the privacy notice; Accept always opens `/chat`; fresh page loads after sign-in and accept |
| 2026-12-01 | Version 1.26: for now the mock shows the notice at every sign-in |
| 2026-12-01 | Version 1.27: chat page with Prompt Bar, Thought Line, source panel, history and member header |
| 2026-12-01 | Version 1.28: citation chips are navy with a document icon |
| 2026-12-01 | Version 1.29: Prompt Bar in its original style; keyboard hint removed |
| 2026-12-01 | Version 1.30: back to the white and navy Prompt Bar; the keyboard hint stays removed |
| 2026-12-01 | Version 1.31: header button to show and hide the source panel |
| 2026-12-01 | Version 1.32: header button to show and hide the chat history sidebar |
| 2026-12-01 | Version 1.33: the show and hide sources button is removed; a source opens by its chip and closes with its close button |
| 2026-12-01 | Version 1.34: left sidebar like Claude's web app, with the logo and sign-out inside it; no page header |
| 2026-12-01 | Version 1.35: profile button and Settings dialog (Account and Appearance) |
| 2026-12-01 | Version 1.36: admin area (six screens and shell); an Admin lands there after accepting the notice |
| 2026-12-01 | Version 1.37: profile photo upload in the Account tab |
| 2026-12-01 | Version 1.38: review fixes (upload recovery, list paging, unanswered screen shows no data) |
| 2026-12-01 | Version 1.39: second review: "Try again" for upload recovery, no sending unless the conversation is open, PR #247 marked closed |
| 2026-12-02 | Version 1.40: toasts at the top on phones and dark in both modes; the session message survives the reload; retry waits for the first upload |
| 2026-12-02 | Version 1.41: the delete question is nested in the history drawer and returns the focus inside it |
| 2026-12-04 | Version 1.42: "Copy as CSV" under each answer table (#94); copy as Markdown not added |
| 2026-12-04 | Version 1.43: the privacy notice has its draft text with a "Draft, waiting for approval" label; do not launch before the draft is approved |
| 2026-12-04 | Version 1.44: sign-in accessibility review (#127): fields stay marked after the 3-second toast; loading is announced |
| 2026-12-04 | Version 1.45: admin review (#139): a field in error takes the focus and is described by its error; a menu item reached by keyboard has a ring |
| 2026-12-04 | Version 1.46: chat checked at 360, 768 and 1280 px (#118); focus kept after closing the drawer, Retry, rating and Delete |
| 2026-12-04 | Version 1.47: history list highlights the open conversation with a sliding gold marker and dims the others; each row can be renamed; answers have a copy button |
| 2026-12-04 | Version 1.48: a copy icon on each code block in an answer |
| 2026-12-04 | Version 1.49: the chat sidebar can be dragged wider, from 288 px to 448 px, and dragged far left to close it |
| 2026-12-04 | Version 1.50: answers are typed out when they arrive |
| 2026-12-04 | Version 1.51: the admin sidebar gets the chat sidebar's sliding gold marker, faded links and resizable edge |
| 2026-12-04 | Version 1.52: answers fade in block by block, as in T3 Code, in place of typing out word by word |
| 2026-12-04 | Version 1.53: the answer fade-in is slower: 900 ms a block, 120 to 250 ms between blocks |
| 2026-12-04 | Version 1.54: the audit log is a timeline grouped by day, not a table |
| 2026-12-04 | Version 1.55: the audit log is a Line Sidebar style list grouped by day, in place of the timeline with icons |
| 2026-12-04 | Version 1.56: the upload page gets the two pills: one that reaches up for a file and swallows it, one that carries it along, fills green and shrinks to "Uploaded" |
| 2026-12-04 | Version 1.57: each audit event is a card with a shadow (a decision for this screen; cards elsewhere stay flat) |
| 2026-12-04 | Version 1.58: coloured action tags and role tags on the audit cards; proposed `actorRole` on audit events |
| 2026-12-04 | Version 1.59: on the audit cards the role tag sits top right and the name is plain text, so a name is not read as a role |
| 2026-12-04 | Version 1.60: an audit event on several files (a batch upload) is one card with a count, the first three names and "Show all" |
| 2026-12-04 | Version 1.61: the Audit log and Accounts screens have no line under their title; a page header's description is optional |
| 2026-12-04 | Version 1.62: the audit action filter is a row of coloured tags in place of a drop-down, and there is a role filter in the same style |
| 2026-12-04 | Version 1.63: Copy as CSV puts a ' before a cell that could run as a formula (review of #325) |
