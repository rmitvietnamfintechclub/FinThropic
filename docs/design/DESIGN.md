# FinThropic design

Layouts, components, pages and behaviour. Colours, type and spacing values are in [THEME.md](THEME.md).

This document guides design. It does not replace the project's sources of truth: issues and acceptance criteria, `docs/ENDPOINTS.md`, `docs/MODELS.md`, `docs/ARCHITECTURE.md` and `docs/CODING_STANDARD.md`. If they differ, follow them and fix this file.

## Principles

1. **Show where answers come from.** A citation is always visible and easy to open.
2. **Be honest about limits.** "Not found in the documents", "service unavailable" and "access refused" are different states with different messages.
3. **Calm and readable.** One main action per view. Long content sits on white.
4. **Never leak.** A refused or deleted source shows no document name, page or text.
5. **Plain words.** Say what happened and what to do next.

## Access

| Who          | Can open                                        | After sign-in |
| ------------ | ----------------------------------------------- | ------------- |
| Guest        | Welcome, sign-in, forgot password, set password |               |
| Member, EBMB | Consent, chat                                   | Chat          |
| Admin        | Admin pages                                     | Admin area    |

- **Guests cannot chat.** There is no guest chat, free trial or sign-up button. Accounts are created by an Admin.
- Chat needs a signed-in, active account that has accepted the privacy notice.
- **An Admin can chat** (Project Leader, 10 December 2026), to check answers after uploading documents and when handling unanswered questions. The admin menu links to the chat, and the chat sidebar links back to the admin area.
- The server decides access. Hiding a link is not protection.

## Pages

Screen numbers are those of #209. Paths marked * are proposals.

| #209  | Page                                      | Path                     | Issue         | Wireframe source (1 December)     |
| ----- | ----------------------------------------- | ------------------------ | ------------- | --------------------------------- |
| 1     | Welcome                                   | `/`                      | #211, PBI-043 | none found; built from this file  |
| 2     | Sign-in                                   | `/sign-in`               | #211          | Claude Design                     |
| 3     | Privacy notice and consent                | `/consent`               | #211          | Claude Design                     |
| 4     | Chat                                      | `/chat`                  | #210          | none (PR #247 closed, not merged) |
| 7     | Admin documents                           | `/admin/documents`       | #211          | none found                        |
| 8     | Batch upload                              | `/admin/upload`          | #211          | none found                        |
| 9     | Accounts                                  | `/admin/accounts`        | #211          | Claude Design                     |
| 10    | Audit log                                 | `/admin/audit`           | #211          | Claude Design                     |
| 11    | Unanswered questions                      | `/admin/unanswered`      | #211          | none found                        |
| 12    | Roster import                             | `/admin/accounts/import` | #211          | none found                        |
| 14    | Page not found                            | any unknown path         | #210          | none (PR #247 closed, not merged) |
| 15    | No access                                 | member opens `/admin`    | #210          | none (PR #247 closed, not merged) |
| 16    | Session expired (page or dialog)          |                          | #210          | none (PR #247 closed, not merged) |
| 17    | Something went wrong                      |                          | #210          | none (PR #247 closed, not merged) |
| extra | Forgot password                           | `/forgot-password`       | #238          | not verified                      |
| extra | Set password (reset and invitation links) | `/set-password`          | #238          | not verified                      |

Not pages:

| #209 | Item                  | Issue | Wireframe source                  |
| ---- | --------------------- | ----- | --------------------------------- |
| 5    | Citation source panel | #210  | none (PR #247 closed, not merged) |
| 6    | Chat history list     | #210  | none (PR #247 closed, not merged) |
| 13   | App shell             | #210  | none (PR #247 closed, not merged) |

PR #247 had changes requested and was closed on 1 December without being merged, so it is not a wireframe source. Claude Design coverage comes from a comment on #209; only the sign-in frame was viewed. "Wireframe source" does not mean approved.

There is no admin dashboard page in the screen list. The admin module plans dashboard numbers; do not design that page until it is confirmed.

## States for every screen

| Page or panel   | States                                                                                                                                       |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in         | empty, loading, wrong details, too many attempts, deactivated account                                                                        |
| Consent         | first sign-in gate, accept, decline                                                                                                          |
| Forgot password | form, same reply for any email, too many attempts                                                                                            |
| Set password    | form, expired or invalid link                                                                                                                |
| Chat            | new, waiting, cited answer, Markdown with wide table, not available, service error, streaming, broken stream with retry, switched off, rated |
| Citation panel  | PDF page, DOCX section, XLSX sheet and row, CSV row, access refused or source gone                                                           |
| History         | list, reopen, delete with confirm, empty                                                                                                     |
| Admin documents | list with level, status, owner and error; search; reclassify; delete with confirm; retry; current and archived versions                      |
| Batch upload    | queued, indexing, ready, failed, retry, duplicate, refused file                                                                              |
| Accounts        | list, search and filters, create, change role, deactivate with confirm, reactivate, resend invitation                                        |
| Roster import   | choose file (.csv), preview, saved rows, invalid rows                                                                                        |
| Audit log       | list, filters, empty                                                                                                                         |

Also design loading, empty and error states wherever a page fetches data.

**Open:** sign-in asks for a "deactivated account" state, while PBI-042 AC2 requires one generic error for a wrong password or unknown email. Agree when the deactivated message may appear.

## Layout

| Width   | Role                     | Behaviour                                                                    |
| ------- | ------------------------ | ---------------------------------------------------------------------------- |
| 360 px  | required                 | One column. No horizontal page scroll. Panels become full screen.            |
| 768 px  | required for chat (#118) | The answer and cited passage stay readable. Chat checked on 4 December 2026. |
| 1280 px | required                 | Side-by-side layouts. Content stays within a maximum width.                  |

- **Welcome:** a dark page that scrolls through the app's own screens (see its specification).
- **Other guest pages:** one focused column or split, no navigation menu.
- **Member shell:** header with the name FinThropic, history and sign-out. Chat is the main area.
- **Citation panel:** beside the chat on desktop, full screen on phone. **Default:** side panel from 1024 px, overlay below (#210 recommends it; checked at 768 px in #118).
- **Admin shell:** side navigation from 1024 px, a menu below. **Default:** separate routes, with `/admin` opening Documents (the Project Leader decides).
- **Admin tables on phones:** rows become stacked cards. A wide table that must stay a table scrolls inside its own box, never the page.

## Components

Use shadcn/ui (`base-nova`) from `web/src/common/ui/` (ADR 0006). To change one for a single screen, wrap it or pass classes inside the package. Do not edit `common/ui` for one screen.

| Element                  | Style                                                                                                                                                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Primary button           | Navy fill, white text. One per view or form                                                                                                                                                                                                       |
| Welcome page buttons     | React Bits Specular Button. Sign in stays a real link                                                                                                                                                                                             |
| Secondary button         | White fill, ink text, control border                                                                                                                                                                                                              |
| Destructive button       | Error fill, white text, always followed by a confirm dialog                                                                                                                                                                                       |
| Link                     | Ink, underlined                                                                                                                                                                                                                                   |
| Card or panel            | Gold fill with ink text for short content; white with a divider border for long content                                                                                                                                                           |
| Citation chip            | One line per document (its PDF and Word copies share it) with a small grey pill per place, `[1] page 3`; 44 px to press. The pill turns gold while its source is open. Above them, "N sources" folds the list; more than 3 documents start folded |
| Selected navigation item | Gold fill, ink text, plus `aria-current`                                                                                                                                                                                                          |
| Input                    | White, control border, visible label above. A placeholder is never the label                                                                                                                                                                      |
| Table                    | White, divider lines, ink text                                                                                                                                                                                                                    |
| Status badge             | Icon and word together: Uploading, Processing, Ready, Failed; Active, Deactivated                                                                                                                                                                 |
| Access level badge       | Word: Member or EBMB                                                                                                                                                                                                                              |
| Message after an action  | **Swipe Toast** (every page): see "Toasts" below                                                                                                                                                                                                  |
| Field in error           | Red border, with a description for screen readers, and the focus moves to it; the words are in a toast                                                                                                                                            |
| Lasting page state       | In the page, where it belongs: empty lists, "not available" answers, refused sources, loading                                                                                                                                                     |
| Dialog and sheet         | White, with shadow; focus stays inside and returns on close                                                                                                                                                                                       |

## Toasts

**Every message that reports the result of an action uses the Swipe Toast, on every page** (Frontend 3). Use `toast.show()` from `web/src/common/ui/toast/toastStore.ts`; the one `<Toaster />` is in the root layout. Do not build another alert box.

| Rule            | Behaviour                                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Where           | bottom right; **on phones (below 640 px) just below the top bar**, 64 px down, clear of the bar's buttons, the question box and the form buttons |
| Tones           | `error` (announced at once), `info` and `success` (announced politely); each has its own icon                                                    |
| Time            | `duration` in ms, with a burning gold line; 0 stays until closed                                                                                 |
| Closing         | close button, swipe or flick towards the near edge (down; up on phones), Escape; pauses on hover, focus and a hidden tab                         |
| Colour          | the same dark card in light and dark mode                                                                                                        |
| Across a reload | a message for the sign-in page is kept in session storage (`utils/signInNotice.ts`), because opening that page empties memory                    |
| Same `id`       | replaces the toast on screen and restarts its time                                                                                               |
| Not for         | lasting states (see Components), or anything the person must act on later                                                                        |

**Open:** a toast that disappears by itself can be missed. Anything important should stay (`duration: 0`).

## Answers and citations

- Citation numbers `[n]` in the text match the chips below the answer.
- The pill names the place by file type: page (PDF), section (DOCX), sheet and row (XLSX), row (CSV).
- The current API contract carries only `page`. Section, sheet and row come with later work; mark such frames as later.
- The "not available" reply is not an error and has no citations.
- A service error never uses the "not found in the documents" wording.
- A refused or deleted source shows only that it is unavailable.
- Answers render through the safe Markdown component. Never raw HTML.

## Error and status messages

| Case                  | The screen should say                                                |
| --------------------- | -------------------------------------------------------------------- |
| Wrong sign-in details | One message that does not say whether the email exists               |
| Too many attempts     | Wait and try again, with the time if known                           |
| Service unavailable   | The assistant cannot answer right now; try again                     |
| Unexpected error      | Something went wrong; show the request id so the member can quote it |
| Session expired       | Sign in again                                                        |
| No access             | This account cannot open this page; offer a way back                 |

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

| Rule | Requirement                                                                                                                                                                                                |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC1  | A signed-out visitor sees an introduction **in English** with a **Sign in** button and **no club content**: no real document name, question or answer. The screens shown are made up, and the page says so |
| AC2  | A signed-in Member or EBMB goes to the chat; an Admin to the admin area                                                                                                                                    |
| AC3  | No horizontal scroll at 360 px; Lighthouse accessibility score at least 90                                                                                                                                 |

**Direction (Project Leader, 26 December, PBI-069):** show the real app, with strong effects around it. It replaces the particle stage of PBI-067. Made-up content may now be shown; real club content may not.

**Screens, in order**

| Screen      | Content                                                                                                                                                                                                                                                                                      |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Header      | The FinThropic mark on a white tile and the name on the left, **Sign in** on the right. It scrolls away with the page                                                                                                                                                                        |
| Opening     | One full screen, playing by itself: in a storm, a drop of liquid gold grows into the FinThropic logo and turns once. Under it the name, one sentence on what FinThropic is, a gold **Sign in** button and **See how it works**, which goes to the next screen. Scrolling dives into the gold |
| Demo        | "Every club answer, with its source.", one sentence, and a film of the chat answering a question, in front of rays                                                                                                                                                                           |
| Three cards | Under "Answers you can check yourself". They stack while scrolling, each with a real screen: ask in English or Vietnamese, search only what you may read, get a straight no                                                                                                                  |
| Bands       | Two crossing bands of large words that move with the scroll. Decoration, hidden from screen readers                                                                                                                                                                                          |
| Access      | The rays again: who gets an account, **Sign in**, the club name, and the note that the screens are made up                                                                                                                                                                                   |

**Effects** (`web/src/components/auth/Welcome/sub-components/`): decoration only, all the text is in the page.

- **Pause button** (WCAG 2.2.2): at the right edge of the opening, the demo and the last screen. One switch for everything that moves by itself.
- **Flashes** (WCAG 2.3.1): the lightning does not strike on a click, so quick clicks cannot make it flash.
- **Speed:** the sentence of the opening is painted with the page and never hidden, as it is the largest text (LCP). The effects start in turn: the logo, the storm, then the rest once the logo is finished. The finished logo is drawn at 1.25 to 2 pixels per CSS pixel; only a moving one may go lower.
- **Reduced motion:** nothing flies or plays; every screen shows its finished state.
- **No WebGL 2 or no scroll-driven animations:** the words and pictures stay, without the effect.
- **Pictures and films** are in `web/public/welcome/`, recorded from the app with made-up content. Record them again when the chat or the document list changes.

**Address:** the welcome page is `/` only. No in-page `#` links or section anchors; a leftover `#...` from an old bookmark is removed on load. There is no "Skip to content" link, because the header has nothing to tab through. **Add one back if links or buttons return to the header.**

**Content rules**

- Only facts about FinThropic. **No invented numbers, ratings, partners, projects or testimonials.**
- Questions, answers, sources and document names in the pictures and films are made up, never from the club (AC1). The footer says so.
- No sign-up, contact form or link to a page that does not exist.
- The text describes the finished product. **Check every claim against what is built before launch.**

**Not taken from the reference:** its palette, Onest (no Vietnamese subset; the app keeps Geist), its viewport-scaled root font size (it affects the whole app and can stop browser text zoom), the Lenis library (a new dependency needs an ADR), the counting loader (the logo intro does this job), the menu overlay, the request form, and its portfolio and statistics sections.

To check a local server, use `/api/health`; the welcome page shows no status.

**Status:** layout built with the theme. AC2 is **not** built: it needs sessions (PBI-042). The AC3 Lighthouse score is not yet measured.

## Page specification: sign-in, `/sign-in`

Sources: #24 (PBI-042), #125, #127, and the sign-in frame of the team's Claude Design wireframe (not recorded as approved).

**Layout:** the clear glass header, whose club name links back to `/`. From 1024 px, two columns: the form card on the left and the large floating logo on the right. Below that, a small logo sits above the card. No pointer trail, so nothing passes behind the form.

**The logo is a progress bar** (unlike the welcome logo, which is always full colour). It floats as an empty pale silhouette. Colour **rises from the bottom, like a growing tree**, with a surface that **waves like water**:

| Fields finished          | Logo           |
| ------------------------ | -------------- |
| none                     | empty          |
| one (normally the email) | half in colour |
| both                     | full colour    |

A field is **finished** when its value is acceptable (a well-formed email; a non-empty password) and the person pauses for 0.7 s or leaves the field, or sends the form. Making a field unacceptable empties its half again. Each field is worth half, in either order. Full colour means the form is complete, **not that the sign-in succeeded**; after wrong details the password is cleared and the logo returns to half. The logo is decoration: nothing depends on it.

**Card** (white, divider edge, 32 px radius): Masked Heading "Use your group account" ("Use your" navy; Frontend 3's wording, no line under it), email, password with a show and hide control, **Sling Button** with "Sign in" under it (no other instruction text), and "Accounts are created by the club's Executive Board." **No register link.**

All messages below are toasts; there is no message box in the card.

| State                                      | What the person sees                                                                                                                                                                                                                                                                       | Fields                                   |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| Empty                                      | the form                                                                                                                                                                                                                                                                                   | empty                                    |
| Missing or malformed                       | "Enter an email like name@rmit.edu.vn." / "Enter your password." in one toast titled "Check your details" for **3 seconds**, or until a field changes. The red borders and the same words as screen reader descriptions stay until a field changes. Focus goes to the first field in error | kept                                     |
| Loading                                    | spinner on the pad, "Signing in…" under it and announced politely, button disabled; fields read only                                                                                                                                                                                       | kept                                     |
| Wrong details (400, 401)                   | "Email or password is wrong." The same for an unknown email                                                                                                                                                                                                                                | email kept, password cleared and focused |
| Too many attempts (429)                    | "Too many attempts. Try again in N minutes." from `Retry-After`; button disabled until then. Without the header: "…in a few minutes.", button usable                                                                                                                                       | email kept, password cleared             |
| Deactivated (403)                          | "This account is no longer active. If you think this is a mistake, contact a club admin." in an information toast                                                                                                                                                                          | email kept, password cleared             |
| Service down (anything else, or no answer) | "Sign-in isn't available right now. Try again in a minute."                                                                                                                                                                                                                                | both kept                                |

**Clearing messages:** changing either field removes field messages and server messages at once. The one exception is a timed "too many attempts" lock, whose message stays while the button is disabled. Only the missing or malformed toast also disappears after 3 seconds; the fields stay marked.

**Checked in #127:** a toast that disappears after 3 seconds can be missed with a screen reader or zoom. The error toast is announced at once (`role="alert"`) and focus moves to the first field in error, so a screen reader reads its label, "invalid" and the message. To keep the message findable after the toast goes, the red border, `aria-invalid` and the description stay on the field until a field changes. The toast itself keeps its 3 seconds and pauses on hover and focus.

Success: Member and EBMB go to `/chat`, Admin to `/admin`.

**Testing locally:** a temporary mock (`web/src/server/mock/`, see `docs/ENDPOINTS.md`) stands in for sign-in, sign-out, consent and the redirects between the pages. `/api/mock/reset` starts again.

"Forgot password?" under the password field opens `/forgot-password` (#238, next section).

**Not built:** the sign-in route itself (#107) does not exist, so **every real attempt currently shows "Sign-in isn't available"**. Redirecting signed-out visitors from `/chat` and `/admin` is #126.

**Open:**

- The request and response in `web/src/contracts/auth.dto.ts` are proposed; agree them with the owner of #107 and the Project Leader.
- `docs/ENDPOINTS.md` says a deactivated account gets 401; the wireframe expects 403 to show its own message. With 401 the person sees "Email or password is wrong." The server must send 403 only after a correct password.
- #125 asks for the shadcn `Button`; the page uses the Sling Button (Frontend 3's choice).

## Page specification: forgot password, `/forgot-password`, and set password, `/set-password`

Sources: #238 (PBI-042.4). The wireframe for these two pages was not verified (see Pages), so the words below are the pages' own.

**Layout:** as sign-in, without the logo: the brand header and one white card in the middle (448 px at most) with a Masked Heading, its first words navy. Main buttons are the navy Specular Button of the guest pages, "Back to sign in" the white one. Messages are toasts, as on sign-in; a field in error keeps its red border and description until it changes.

**Forgot password:** "Forgot your password?", one line, the email, "Send the link", and "Remembered it? Sign in".

| State                                    | What the person sees                                                                                                                                                                                                                                              |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Malformed email                          | "Enter an email like name@rmit.edu.vn." for 3 seconds; focus on the field; nothing is sent                                                                                                                                                                        |
| Sending                                  | "Sending…" in the button, announced politely; the field read only                                                                                                                                                                                                 |
| Sent (202), **the same for every email** | "Check your email": "If (the email) has an account, a link to set a new password is on its way. It works once, for one hour." Then "Nothing after a few minutes? Check your spam folder, or ask again." ("ask again" goes back to the form) and "Back to sign in" |
| Too many requests (429)                  | "Too many requests. Try again in N minutes." from `Retry-After`                                                                                                                                                                                                   |
| Service down                             | "Password reset isn't available right now. Try again in a minute."                                                                                                                                                                                                |

**Set password:** opened from the reset email (`supabase/templates/recovery.html`); built for the invitation link too. "Set a new password" for a reset link, "Set your password" for an invitation. New password with the rule under it ("At least 15 characters. A few words you will remember make a good one."), the same again, one show and hide control for both, then "Set password". Opening the page checks nothing: the server checks the link only when the password is sent, so an email scanner that opens links cannot use it up. The page is not in the `(guest)` route group: someone signed in to another account in the same browser can still use the link.

| State                                                            | What the person sees                                                                                                                                                                                                                   |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Link missing or malformed, or refused by the server (401)        | "This link doesn't work": "This link has expired or was already used. A link works once, for one hour." Then "Ask for a new link" (to `/forgot-password`); for an invitation, "Ask a club admin to send you a new invitation." instead |
| Under 15 characters, over 72 bytes, or the two are not the same  | "Use at least 15 characters.", "Use a shorter password. The limit is 72 characters without marks; a letter with a mark counts as 2 or 3." or "The two passwords are not the same." for 3 seconds; focus on that field; nothing is sent |
| Password refused by Supabase Auth (400), after the link was used | "Password refused": "This password was refused, and the link has now been used. Choose another password." Then the same "Ask for a new link" (or, for an invitation, the admin line) as above                                          |
| Setting                                                          | "Setting…" in the button, announced politely; the fields read only                                                                                                                                                                     |
| Too many attempts (429)                                          | "Too many attempts. Try again in N minutes."                                                                                                                                                                                           |
| Service down                                                     | "Setting a password isn't available right now. Try again in a minute."                                                                                                                                                                 |
| Done (204)                                                       | "Password set": "Your password is set. Sign in with it now." and "Any other device signed in to your account is now signed out.", then "Sign in"                                                                                       |

**Not built:** the invitation email (#105) still uses Supabase's own template, so its link does not open this page yet.

## Page specification: privacy notice, `/consent`

Sources: #19 (PBI-016), #108, #109, #211. Decline behaviour **approved by Frontend 3** on 1 December.

**When it appears:** after a successful sign-in, when the person has not accepted yet, before any other page of the app. Not after every sign-in. The server decides (#108, #126).

**For now, in mock mode only (Frontend 3): every sign-in shows the notice**, to test the screen. This is temporary and differs from the rule above: set `ASK_CONSENT_ON_EVERY_SIGN_IN` to false in `web/src/server/mock/handlers.ts` to change it back.

**Layout:** **no header** (Frontend 3); one white card centred on the page (672 px at most): Masked Heading "Privacy notice" ("Privacy" navy), one line of introduction, the notice in its own scrolling box, a line saying what declining does, then **Decline** and **Accept**. On phones the buttons stack with Accept on top.

**Text:** a **draft** in plain English (#109), under a gold "Draft, waiting for approval. This text may still change." label. Six short sections: what we store (account: name, email, role, status, semester, time of consent; conversations: questions, answers with their citations, titles, ratings; monitoring numbers per answer: outcome, retrieved chunk IDs and scores, tokens, cost, time taken), why, where it is processed (Vercel, Supabase, Gemini), how long (6 months, from #108 and #109; deleting a conversation deletes its messages), who can see it (the person their own conversations; Admins the account details and monitoring numbers, not questions or answers, as in `docs/MODELS.md`; the audit log; the technical team), and the person's choice. Every statement comes from the repository docs; what they do not settle is listed for the approver at the top of `ConsentNotice/noticeContent.ts`. Reading lines are at most 70 characters. **Do not launch before the Head of Technology approves the draft**: the approver's change sets `NOTICE_IS_DRAFT` to false, which removes the label. Vietnamese only if asked.

| Action or result                   | What happens                                                                                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Accept                             | "Saving…", both buttons disabled; once saved, **an Admin goes to `/admin`, everyone else to `/chat`**, with a fresh page load                          |
| Accept cannot be saved             | stays on the notice; an error toast that stays; buttons usable again                                                                                   |
| Accept with an ended session (401) | to `/sign-in`, with "Your session has ended. Sign in again."                                                                                           |
| **Decline**                        | "Signing out…"; **signs out and returns to `/sign-in`; the person does not get in**. Toast: "You need to accept the privacy notice to use FinThropic." |
| Decline when sign-out fails        | still returns to `/sign-in`; the toast also says sign-out was not confirmed                                                                            |

The decline toast stays until closed or a sign-in field changes. Signing in again shows the notice again.

**Built:** Accept calls the real `POST /api/consent` (#108), which saves `profiles.consent_at` once and answers `{consentAt, role}`; the server sends everyone who has not accepted to `/consent` and everyone who has away from it. Locally, with the mock on, the temporary mock answers instead and saves the acceptance in a signed cookie until the browser closes or `/api/mock/reset` is opened. The text is still a draft until the Head of Technology approves it.

**Open:** `docs/ARCHITECTURE.md` names Frontend 2 for this page; #109 names Frontend 3.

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

| Width          | History                                                      | Source panel                                  |
| -------------- | ------------------------------------------------------------ | --------------------------------------------- |
| from 1024 px   | sidebar, 288 px; its right edge drags it wider, up to 448 px | beside the chat, 352 px (416 px from 1280 px) |
| below 640 px   | full-screen drawer from "History"                            | full screen                                   |
| 640 to 1023 px | 320 px drawer                                                | 448 px sheet over the chat                    |

On screens past 1920 by 1080 these widths grow with the rest of the page (THEME.md, "Screen scale").

This answers the #210 open point with its recommendation (overlay below 1024 px). **Checked (#118)** at 360 by 740, 768 by 1024 and 1280 by 800: no page scrolls sideways in any state (wide table, long words, source open, history drawer, delete question, profile menu, settings), and every action works. Focus never falls to the page: closing the drawer by choosing or deleting a conversation returns it to "Open sidebar"; Retry moves it to the conversation, not the question box, so a phone keyboard does not open; a rated answer keeps it on the thumb pressed, and "Delete" keeps it while the delete runs. The inline `[n]` markers are smaller than 44 px, as text links in a sentence may be; the chip below the answer is the full-size way to open the same source.

- **Left sidebar, like Claude's web app (Frontend 3):** there is no header across the page.
  - **Open (from 1024 px, 288 px wide):** logo and "FinThropic" with a close button at the top; "New chat", search and history in the middle; the profile button at the bottom.
  - **Closed:** a 64 px strip with "Open sidebar", "New chat" and the avatar. **No logo.** It starts open, and the choice lasts until the page is reloaded.
  - **Resizing (from 1024 px):** the right edge of the open sidebar is a handle ("Resize sidebar", a vertical separator) to show more of long titles: drag it, or focus it and use the arrow keys (16 px a step; Home and End for the narrowest and widest). 288 px to 448 px, so it never takes over the page. Dragged well past the narrowest (the edge left of 160 px), the sidebar fades to 40% as a warning, and letting go there closes it, as the close button does (the focus moves to "Open sidebar"; it reopens at 288 px). Dragging back before letting go cancels. The arrow keys never close it. A double click goes back to 288 px. The width lasts until the page is reloaded. Phones and tablets keep the drawer.
  - **Short screens (560 px high or less):** "New chat" and the search scroll away with the list; the logo row and the profile button stay. The admin menu drops its top and bottom padding.
  - **Below 1024 px:** a slim top bar with "Open sidebar" and "New chat", without the logo. The sidebar opens as a drawer with the same content.
  - A failed sign-out keeps the person on the page and says so.
- **Deleting from the drawer:** the question opens nested in it. Focus returns to the button that asked, or to "New chat" when its row is gone.
- **Profile button, like Claude's web app (Frontend 3):** avatar, name and role at the bottom of the sidebar (the avatar alone when closed). It opens a menu with the email, **Settings** and **Sign out**. The avatar is the person's photo, or their initials without one. On the chat page an Admin also has an **Admin** link to `/admin` just above it (the icon alone when closed; in the drawer below 1024 px); a Member and EBMB never see it.
- **Settings dialog:** full screen below 640 px; otherwise 704 px wide with the tabs on the left.
  - **Profile photo (member and Admin):** at the top of the Account tab, "Upload photo" or "Change photo", and "Remove photo". Choosing a file saves it at once. JPG, PNG or WebP up to 5 MB; no SVG. The browser keeps the centre square, makes it 256 px and re-saves it as JPEG, which drops hidden details such as where it was taken. It shows on the profile button; lists of accounts do not show it.
  - **Account:** the person may change the **display name** and the **password** (at least 15 characters and at most 72 bytes, typed twice, different from the current one; a letter with a mark counts as 2 or 3 bytes, and a password over the limit gets its own message). **Email and role are read-only:** an Admin manages them. Problems follow the field rule ("Field in error"): red border, the same words as a description for screen readers, the focus on the field, and the words in a toast. A wrong current password marks the current one; a password the server refuses marks the new one; too many attempts (429) marks the current one and says how long to wait ("Too many attempts. Try again in N minutes."), and that toast stays until it is closed or a field changes. A refused photo has no field, so it has only the toast. Closing the dialog forgets what was typed. Status and semester are not shown.
  - **Appearance:** Mode (Light, Dark, System), Theme colour (Club, Ocean, Forest, Plum), Corners (Rounded, Square), Text size (Default, Large), and "Reset to default". Changes apply at once. See THEME.md, "Appearance".
- **Question box:** React Bits **Prompt Bar**, white with a control border, round navy send button whose arrow becomes a stop square. No keyboard hint under the field (Frontend 3). Enter sends; Shift and Enter adds a line; Enter does nothing while an input method is composing. At most 1000 characters, with a counter from 800. An empty question sends nothing. Its sources, commands, model and effort pickers, attachments and dictation are removed: FinThropic has none of them. Its label is for screen readers only.
- **Waiting:** React Bits **Thought Line**, "Searching club documents…" with a pulsing sparkle, shimmer and timer; "Writing the answer…" while streaming; afterwards a quiet "Answered in 2.4s" ("Searched for" when nothing was found). No list of thinking steps: the server reports none.
- **Question:** gold bubble on the right. **Answer:** plain text on white.

| State                | What the screen shows                                                                                                                                                                                                                                                                                                                                    |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New chat             | "Ask a question about your club documents.", that answers come only from them, and a Vietnamese line                                                                                                                                                                                                                                                     |
| Waiting              | Thought Line; the send button stops the request                                                                                                                                                                                                                                                                                                          |
| Cited answer         | `[n]` markers in the text and the sources list: one line per document, a pill per place, `[n] page` (or section, sheet and row, row)                                                                                                                                                                                                                     |
| Markdown, wide table | the table scrolls inside its own box, never the page; under it a quiet "Copy as CSV" button copies the cells as shown (header row first, markers as `[n]`), with a success or error toast. A cell that starts with `=`, `+`, `-` or `@` (and is not a plain number) gets a `'` in front in the copied CSV, so a spreadsheet does not run it as a formula |
| Code block           | scrolls sideways in its own box; a copy icon ("Copy code") in its top-right corner copies only that code, with a tick for 2 seconds and the toast "Code copied."; without clipboard access an error toast asks to select and copy instead; a long line ends before the icon                                                                              |
| Not available        | grey note with the reply and "Try rephrasing your question or contact a club administrator."; no chips                                                                                                                                                                                                                                                   |
| Service error        | red-bordered note, "The assistant cannot answer right now. Try again.", request id, Retry; never the not-found wording                                                                                                                                                                                                                                   |
| Too many questions   | the wait time if known, Retry                                                                                                                                                                                                                                                                                                                            |
| Streaming            | the text so far under the Thought Line; each new block fades in, as in T3 Code. An answer that arrives whole appears whole, with its sources and rating                                                                                                                                                                                                  |
| Broken stream        | the partial text, "The connection was interrupted. This answer is incomplete.", Retry. The wireframe says the partial answer is saved; it is not, so the screen does not say so                                                                                                                                                                          |
| Stopped              | "You stopped this answer.", Retry                                                                                                                                                                                                                                                                                                                        |
| Switched off (404)   | a note, a gold line above the box, and the box disabled                                                                                                                                                                                                                                                                                                  |
| Copied               | a copy button before the thumbs ("Copy answer") puts the answer's Markdown on the clipboard, with a "Sources:" list under it so the [n] markers still make sense when pasted; the icon becomes a tick for 2 seconds and a toast says "Answer copied." Without clipboard access, an error toast asks to select and copy the text instead                  |
| Rated                | thumbs up or down, then gold on the choice and "Feedback submitted"                                                                                                                                                                                                                                                                                      |
| Session ended (401)  | to `/sign-in` with "Your session has ended. Sign in again."                                                                                                                                                                                                                                                                                              |

**Source panel:** gold card with the document name, file type and place; below it the text of the cited page, section or sheet, in muted ink, with the cited passage highlighted in it (THEME.md, "Chat") and named "Cited passage, highlighted in the text around it". The panel opens at the passage, with some of the text above it still in view; nothing moves when the whole passage already shows. A long page is cut around the passage and marked "…". Without the text around it, the passage stands alone under "Cited passage". Table rows show as a table that scrolls sideways inside the panel (the first row is a normal row); in a table only the cited cells are highlighted. A screen reader hears where the passage starts and ends. PDF page, DOCX section, XLSX sheet and row, CSV row. Refused or deleted: only "Access unavailable", never the name, the passage or the text around it. Every opening asks the server again. Escape closes it, and focus returns to the chip.

**History:** navy "New chat", newest first, the open one gold. The search icon in the header ("Search chats", also Ctrl+K or Cmd+K) opens a field that searches by title; Escape closes it and clears the filter. Opening another conversation slides the gold to it, and while one is open the others are dimmed (values in THEME.md, "Chat"); the conversation fades in. "New chat" removes the gold and the dimming. Each row has one menu button ("Actions for <title>") with Rename and Delete (when it shows: THEME.md, "Chat"). On Rename the row itself becomes the field, with no box of its own: the title stays in place at the same size and weight with the date under it, the row keeps its height and colour, and only a 2 px ink outline around the row shows it is being edited. The text starts selected; Enter or leaving the field saves, Escape cancels (in the phone drawer only the field closes, not the drawer), and an empty or unchanged title changes nothing. Enter and Escape give the focus back to the menu button. The result is a toast: "Conversation renamed." or, when it fails, words chosen from the status (the server sends a status and a code, not a sentence): "This conversation no longer exists." (404, the row is dropped), "That title is not valid. Use 1 to 100 characters." (400), "Too many requests. Wait a moment, then try again." (429), otherwise "We could not rename the conversation. Try again." (the old title stays), with the request id under it when there is one. Deleting fails with the same words ("delete" in place of "rename"). The routes are real (`docs/ENDPOINTS.md`). After the first answer of a new chat the conversation appears at the top of the list, and every later question in it goes to the same conversation (its id is sent); each answer moves it to the top. A conversation that was deleted elsewhere shows "This conversation no longer exists." with "Start a new chat" in place of its messages. Delete asks first ("Delete conversation?", Cancel, red Delete). Empty: "No conversations yet", "Start a new chat to see it here."

**Not final:** the dialogs use Base UI directly, not shadcn's dialog. The routes of the chat are real, with the streamed answer, the sources of every file type and the ratings; the local mock answers in their place only when it is switched on (see `docs/ENDPOINTS.md`).

### Admin area, `/admin`

Source: #211 items 4 and 5, #210 item 4 (admin navigation), #136 to #138, #130, #135, #237, PBI-021, 022 and 031. There is **no approved wireframe**: #211 asks for greyscale Figma frames, and these screens were built in code first (Frontend 3). Admin only.

**Open point of #211, tabs or routes. Proposal: separate routes with a side navigation.** Each screen has its own link to share, the back button returns to the last screen, and each route can be guarded and loaded on its own. `/admin` opens Documents. The Project Leader decides. (The two checks in "judge by" have not been tried in a browser yet.)

**Shell:** like the member sidebar. 256 px with the logo and an "Admin" tag, the five links (the current one on a gold marker with `aria-current`) and the profile button. It behaves like the chat sidebar too: the gold slides to the page just opened and the other links fade back (full ink on hover or focus); its right edge drags from 256 px up to 384 px, and dragged far to the left it fades and closes when let go. The closed icon strip keeps a plain gold current icon. Closed: a 64 px strip of icons without the logo. Below 1024 px: a slim bar and a drawer. The last item of the menu is **Chat**, in the open sidebar, the icon strip and the drawer. After signing in, and after accepting the notice, an Admin lands here.

**Shared rules:** one h1 and at most one navy primary action in the page header. Tables from 768 px, cards below. Row actions sit behind a "..." button; the item reached with the arrow keys has a ring as well as a fill. Deleting, deactivating, reactivating and changing access or role are confirmed first. Every list has loading, empty and error with "Try again"; results of actions are toasts. Status is an icon and a word.

| Screen        | Route                    | What it has                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Documents     | `/admin/documents`       | search by name; filters for status, access level, and current or archived versions; name with version and what it replaces; access (EBMB is gold with a lock); status with the failure reason; owner and date. Change access, delete, Retry on failed files. Refreshes while a file is processing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Upload files  | `/admin/upload`          | **two pills.** The first, in place of the dashed drop zone, takes real files by drop or click: dragged over, it reaches up (it lifts and grows); dropped or chosen, a file icon drops into it and it gulps. The second is the upload button: once sending starts it shows "Uploading 42%" with a file icon riding on the edge of a green fill, and when the files have arrived it fills green and shrinks to "Uploaded" with a tick and a few bubbles. Progress is the share of files finished, with a slow creep toward 90% while waiting and a speed limit (about 2 seconds from empty to full), so a single file or the local mock, which sends nothing, still travels. If a file did not transfer it ends as "Sent with errors" in a red outline, not green. With reduced motion nothing flies or floats and the states change at once. Then: drop or choose; access level (**EBMB by default**); academic year or effective date (one is required); per file, an older version it replaces                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Accounts      | `/admin/accounts`        | search by name or email; role and status filters; create (name, email, role, semester); change role; deactivate; reactivate; resend invitation (only before the first sign-in). Nobody can change their own role or status. The list shows each account's semester under its role, or "No semester". The status is **Invited** until the first sign-in, then Active, or Deactivated; the status filter has one choice for the first two, "Active or invited". In the create form, what is wrong with a field is also shown under that field, not only in the toast                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Import roster | `/admin/accounts/import` | choose a .csv; preview with New, Existing and Invalid counts and rows; create; saved result with the rows not created                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Audit log     | `/admin/audit`           | filters for who, from and to, and drop-down fields for **action** and **role**; on a phone all but "Who" are behind a "Filters" button (THEME.md); "Clear filters" resets them all; read only; empty with and without filters. The events are a **line list** in the style of React Bits' Line Sidebar, not a table: a heading for each day (newest first), and under it each event as its own **card** (surface fill, thin border, a soft shadow) on a line, with a thin marker line on the left and the time in mono type. Each card has three levels that can be read at a glance: a **coloured tag for the action** with its icon (upload green, delete document red, level change gold, create account blue, role change purple, deactivate red, reactivated teal), a **role tag** at the top right of the card (Admin solid ink, EBMB gold, Member outlined, System dashed; none when the log does not know the role), kept away from the name, and below the action "By <name>" as plain text: a name has no colour and no weight, so it is not read as a role, and the target in a mono box. **An event on several things**, such as a batch upload, is one card: the count ("6 files") in medium weight, the first three names in mono boxes, and a button "Show all 6 (3 more)" that opens the whole list (it scrolls inside the card when long) and then reads "Show fewer"; the button has `aria-expanded`. The words are always there, so colour never carries the meaning alone. Near the pointer, cards glide a few pixels to the right, their shadow deepens and their line grows and darkens; it eases back when the pointer leaves, and with reduced motion it follows without easing. Touch has no such effect. Deleting a document and deactivating an account have a red line, and the action says it in words too. The pager under it is unchanged |
| Unanswered    | `/admin/unanswered`      | **only a notice that it waits for a decision; no data.** Not in the admin menu until the request list (#393) is built                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

**Recovering an upload:** if telling the server the files arrived fails, the batch is kept and "Try again" sends that again. Retry on a file that never arrived sends the file again, one retry at a time. Retry shows only after the first upload has finished, and the batch is marked as uploaded only when no file is still on its way.

**An ended session** (401) anywhere in the chat, history, source panel, settings or admin screens opens sign-in with "Your session has ended. Sign in again." Chat sends nothing unless the conversation on screen is open. A list whose current page loses its last row goes back to the last page with rows.

**Batch upload states:** Queued, Uploading, Indexing (the documents list calls the same status Processing), Ready, Failed with Retry, Duplicate (flagged, the first copy kept), Refused with the reason (type, over 20 MB, empty, already in the list, more than 20 files). The statuses are asked again every 1.5 s, and announced when the batch is sent and finished.

**Flows (#211 item 5):** upload a batch, watch it, retry the failed file; create an account, then deactivate it. Both run on the local mock, except creating the account, which calls the real route.

**Not final:**

- `docs/ENDPOINTS.md` says which routes are real and which are still a local mock. No file content reaches the mock.
- The roster import reads CSV only (#497), though PBI-031 also asks for .xlsx.
- **Unanswered questions needs a decision:** no issue or route defines it, and `docs/MODELS.md` lets Admins see monitoring numbers, not question text. There is no contract, route or data until the Project Leader decides, including what the privacy notice must say.
- Pages are guarded on the server by the `(admin)` route-group layout (#126); with the local mock on, the mock's redirects decide instead.
