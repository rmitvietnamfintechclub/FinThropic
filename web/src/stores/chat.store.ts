import { create } from "zustand";

// What the chat packages share, because a package never imports another: ChatWindow, ChatHistory,
// and CitationViewer. Only ids and what is already on screen, never a response.

export interface OpenCitation {
  chunkId: string;
  number: number;
}

interface ChatState {
  /** The citation whose source panel is open. */
  citation: OpenCitation | null;
  /** The conversation on screen; null is a new chat. */
  activeId: string | null;
  /** Asks ChatWindow to show a conversation (id) or a new chat (null). `n` marks each request. */
  request: { id: string | null; n: number };
  /** Goes up when the history list should be loaded again. */
  historyVersion: number;
  /** The history drawer, below 1024 px. */
  historyOpen: boolean;
  /** The history sidebar on the left, from 1024 px. */
  sidebarHidden: boolean;
  toggleSidebar: () => void;
  openCitation: (citation: OpenCitation) => void;
  closeCitation: () => void;
  show: (id: string | null) => void;
  setActive: (id: string | null) => void;
  refreshHistory: () => void;
  setHistoryOpen: (open: boolean) => void;
}

export const useChatStore = create<ChatState>((set) => ({
  citation: null,
  activeId: null,
  request: { id: null, n: 0 },
  historyVersion: 0,
  historyOpen: false,
  sidebarHidden: false,
  toggleSidebar: () => set((state) => ({ sidebarHidden: !state.sidebarHidden })),
  openCitation: (citation) => set({ citation }),
  closeCitation: () => set({ citation: null }),
  show: (id) =>
    set((state) => ({
      request: { id, n: state.request.n + 1 },
      activeId: id,
      citation: null,
      historyOpen: false,
    })),
  setActive: (activeId) => set({ activeId }),
  refreshHistory: () => set((state) => ({ historyVersion: state.historyVersion + 1 })),
  setHistoryOpen: (historyOpen) => set({ historyOpen }),
}));
