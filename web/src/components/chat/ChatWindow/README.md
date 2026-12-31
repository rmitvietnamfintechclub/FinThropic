# ChatWindow

Owner: Frontend 3. PBI-005, PBI-011, PBI-019, PBI-028, PBI-029.

The conversation and the question box, with every chat state (docs/design/DESIGN.md, "Chat"). `sub-components/Markdown.tsx` renders the answer (ADR 0031); while it streams, `markdownStreamBlocks.ts` cuts it into blocks, so a finished block is not rendered again. `sub-components/MarkdownTable.tsx` wraps each answer table in its own scroll box with "Copy as CSV" (`tableCsv.ts`, `hooks/useCopyTable.hook.ts`). It shares the open citation and conversation with the other chat packages through `src/stores/chat.store.ts`.
