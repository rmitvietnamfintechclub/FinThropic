# CitationViewer

Owner: Frontend 3. PBI-019, PBI-051.

Shows the cited page, section, sheet and row, or row; beside the chat from 1024 px, over it below. When the server sends the text around the passage, it is shown with the passage highlighted and scrolled into view (`passageBlocks.ts`, `hooks/useShowHighlight.hook.ts`); otherwise the passage is shown alone. A refused or deleted source shows nothing but that it is unavailable. The open citation comes from `src/stores/chat.store.ts`.
