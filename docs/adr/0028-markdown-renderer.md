# 0028 Markdown renderer for chat answers

Status: proposed (decision to be confirmed in #93)
Date: 2026-12-04 Decided by: Frontend 3 (Hoang Minh)

## Context

Chat answers arrive as Markdown with tables, lists, headings, code blocks and `[n]` citation
markers, and later as a stream. Today `ChatWindow/sub-components/Markdown.tsx` is a small
hand-written stand-in (145 lines, no dependency). The renderer must never read raw HTML, never
use `dangerouslySetInnerHTML` (ESLint forbids it), and must not load remote images. Issue #90 asked for a time-boxed trial (2 h) of `react-markdown` + `remark-gfm` against lifting parts of
T3 Code (MIT, `pingdotgg/t3code`), before #91 builds the real renderer.

## Options

The trial ran in a scratch folder outside the repository, at T3 Code commit `3693a81` (and
`8f26ed7` for `markdown-incremental.ts`, which T3 deleted on 2026-11-22). Both options rendered
the same three synthetic answers (a table, a list with headings, a code block) and one hostile
answer (`<script>`, an `<img onerror>` tag, a remote Markdown image, a `javascript:` link). The
streaming case renders every word-by-word prefix of the answer. Sizes are esbuild
`--minify`, React left external, then `gzip -9`. Times are Node 24, server rendering, one laptop;
only the ratio between options matters.

1. **`react-markdown` 10.1.0 + `remark-gfm` 4.0.1.** About 35 lines of our own code (options and
   component overrides). Cost: two direct dependencies that bring 94 packages (about 7.8 MB
   installed, MIT except one ISC) and about 50 KB gzip in the browser. Re-parses the whole answer
   on every streamed word, so the cost grows with the answer.
2. **Lift T3 Code.** `ChatMarkdown.tsx` is 2,273 lines today (1,623 at `8f26ed7`), imports about
   60 modules from T3's own app and packages, and now parses with `@pierre/words`, a WASM parser
   shipped as a local tarball. It cannot be lifted in the time box. `MarkdownTable.tsx` (121
   lines) is mostly a copy menu built on T3's i18n, icons, clipboard serialisers and UI kit; our
   stand-in's scrolling table wrapper already covers what we need. What lifts cleanly is two small
   files that sit **on top of option 1** (T3 used `react-markdown` itself until November 2026):
   `markdownStreamBlocks.ts` (109 lines, plus an 8-line slug helper) and `markdown-incremental.ts`
   (98 lines, type-only imports).
3. **Mix:** option 1 now, and add the lifted `markdownStreamBlocks.ts` when streaming lands, with
   T3's MIT notice.

|                                     | 1. react-markdown + remark-gfm                | 2. T3 pieces on top of 1      | Current stand-in |
| ----------------------------------- | --------------------------------------------- | ----------------------------- | ---------------- |
| Lines pulled in                     | 0 (about 35 of ours)                          | 215 lifted + about 37 of ours | 0 (145 of ours)  |
| Direct dependencies added           | 2                                             | the same 2, nothing more      | 0                |
| Packages installed                  | 94, about 7.8 MB                              | the same                      | 0                |
| Browser size (min / gzip)           | 167 KB / 50.8 KB                              | 170 KB / 52.0 KB              | 2.6 KB / 1.2 KB  |
| Table (alignment, bold in cells)    | pass                                          | pass, same output             | pass             |
| List with headings, nested list     | pass                                          | pass, same output             | no nesting       |
| Code block                          | pass, escaped, `language-ts` class            | pass, same output             | not supported    |
| Streaming, 477 chars, 114 renders   | pass, 0 errors, 903 ms                        | pass, 0 errors, 302 ms        | not measured     |
| Streaming, 3,942 chars, 951 renders | pass, 0 errors, 24.4 s (about 26 ms a word)   | pass, 0 errors, 1.2 s         | not measured     |
| Raw HTML                            | dropped (`skipHtml`)                          | dropped                       | never parsed     |
| Remote image                        | no `<img>`; `img` override shows the alt text | the same                      | not parsed       |
| `javascript:` link                  | `href` emptied by the default URL transform   | the same                      | links stay text  |

What broke or needs care:

- A half-arrived table row renders as a table with an empty cell, and an unclosed code fence
  swallows the rest of the text until it closes. Both are normal for streaming Markdown and
  correct themselves when the text completes.
- `1. one`, blank line, `2. two` becomes one loose list (CommonMark), not three lists; the current
  test that expects three `start` values must change. `Intro`, blank line, `2. two` still gets
  `start="2"`.
- `[n]` markers stay plain text, so citation chips need a small remark plugin of our own.
- `markdownStreamBlocks.ts` returns no split (falls back to one whole parse) for raw HTML,
  footnotes, link definitions, repeated heading text and `\r`. `markdown-incremental.ts` depends on
  how `react-markdown` calls its parser, and T3 has since removed it: do not lift it.

## Decision

To be confirmed in #93. Proposed: option 3. Use `react-markdown` + `remark-gfm` in #91, with
`skipHtml`, the default URL transform, and overrides for `img` (never render `<img>`), `a`
(`rel="noopener noreferrer"`) and `table` (the scrolling region we have now). Do not lift
`ChatMarkdown.tsx` or `MarkdownTable.tsx`. When streaming lands, lift `markdownStreamBlocks.ts`
with T3's MIT notice in `THIRD_PARTY_NOTICES.md`, so finished blocks are memoised; the trial shows
about 20 times less work on a 4,000-character answer.

## Consequences

- Full CommonMark and GFM (nested lists, code blocks, alignment) with no parser of our own to
  maintain, and safety from configuration rather than from hand-written rules.
- About 50 KB gzip more in the chat page bundle; check it with `bun run build` in #91.
- Re-check streaming cost on a real device when #91 or the streaming issue lands; without block
  splitting, a long answer costs tens of milliseconds per word.
