"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "@/common/ui/toast/toastStore";
import type { ConversationSummaryDto } from "@/contracts/conversations.dto";
import { useChatStore } from "@/stores/chat.store";
import { leaveIfSignedOut } from "@/utils/leaveIfSignedOut";
import { problemWith } from "../historyMessages";
import {
  deleteConversation,
  listConversations,
  renameConversation,
} from "../services/chatHistory.service";

// State and event handlers of the history list. No JSX.

type Status = "loading" | "ready" | "failed";

export function useChatHistory() {
  const [items, setItems] = useState<ConversationSummaryDto[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [search, setSearch] = useState("");
  /** 0 while the search field is closed. Each opening counts up, which gives the field the focus. */
  const [searchOpened, setSearchOpened] = useState(0);
  /** The conversation waiting for the delete to be confirmed. */
  const [toDelete, setToDelete] = useState<ConversationSummaryDto | null>(null);
  const [deleting, setDeleting] = useState(false);
  /** The conversation whose title is being edited, and whether the new one is being saved. */
  const [editingId, setEditingId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  /** The conversation the delete question was last about. */
  const asked = useRef("");
  const [attempt, setAttempt] = useState(0);
  const version = useChatStore((state) => state.historyVersion);
  const activeId = useChatStore((state) => state.activeId);
  const show = useChatStore((state) => state.show);

  useEffect(() => {
    let stale = false;
    listConversations().then(
      (list) => {
        if (stale) return;
        setItems(list.items);
        setStatus("ready");
      },
      (error: unknown) => {
        if (!stale && !leaveIfSignedOut(error)) setStatus("failed");
      },
    );
    return () => {
      stale = true;
    };
  }, [version, attempt]);

  /** The server no longer has this conversation, so the list drops it (and a chat showing it starts anew). */
  function forget(id: string) {
    setItems((all) => all.filter((item) => item.id !== id));
    if (id === useChatStore.getState().activeId) show(null);
  }

  async function confirmDelete() {
    if (!toDelete || deleting) return;
    setDeleting(true);
    try {
      await deleteConversation(toDelete.id);
      setItems((all) => all.filter((item) => item.id !== toDelete.id));
      if (toDelete.id === useChatStore.getState().activeId) show(null);
      setToDelete(null);
      toast.show({
        id: "history",
        tone: "success",
        title: "Conversation deleted.",
        duration: 4000,
      });
    } catch (error) {
      if (leaveIfSignedOut(error)) return;
      const problem = problemWith("delete", error);
      setToDelete(null);
      if (problem.gone) forget(toDelete.id);
      toast.show({
        id: "history",
        tone: "error",
        title: problem.title,
        lines: problem.lines,
        duration: 6000,
      });
    } finally {
      setDeleting(false);
    }
  }

  /** Saves a new title. An empty or unchanged one simply ends the editing. */
  async function rename(conversation: ConversationSummaryDto, typed: string) {
    const title = typed.trim();
    if (renaming) return;
    if (!title || title === conversation.title) {
      setEditingId(null);
      return;
    }
    setRenaming(true);
    try {
      const renamed = await renameConversation(conversation.id, title);
      setItems((all) =>
        all.map((item) => (item.id === renamed.id ? { ...item, title: renamed.title } : item)),
      );
      setEditingId(null);
      toast.show({
        id: "history",
        tone: "success",
        title: "Conversation renamed.",
        duration: 4000,
      });
    } catch (error) {
      if (leaveIfSignedOut(error)) return;
      const problem = problemWith("rename", error);
      setEditingId(null);
      if (problem.gone) forget(conversation.id);
      toast.show({
        id: "history",
        tone: "error",
        title: problem.title,
        lines: problem.lines,
        duration: 6000,
      });
    } finally {
      setRenaming(false);
    }
  }

  const wanted = search.trim().toLocaleLowerCase();

  return {
    status,
    total: items.length,
    items: wanted ? items.filter((i) => i.title.toLocaleLowerCase().includes(wanted)) : items,
    search,
    setSearch,
    searching: searchOpened > 0,
    searchOpened,
    openSearch: () => setSearchOpened((n) => n + 1),
    /** Closes the field and shows every conversation again. */
    closeSearch: () => {
      setSearch("");
      setSearchOpened(0);
    },
    activeId,
    show,
    toDelete,
    deleting,
    askDelete(conversation: ConversationSummaryDto) {
      asked.current = conversation.id;
      setToDelete(conversation);
    },
    /**
     * Where the focus goes when the question closes: back to the menu button of the row. A deleted
     * row takes that button with it, so then to "New chat" of the same list. Left to itself, the
     * dialog would pick a button behind the history drawer.
     */
    focusAfterDelete(): HTMLElement | true {
      // The sidebar and the drawer each have a list, so take the one on screen.
      const shown = (selector: string) =>
        [...document.querySelectorAll<HTMLElement>(selector)].findLast(
          (item) => item.checkVisibility?.() ?? true,
        );
      return (
        shown(`[data-row-menu="${CSS.escape(asked.current)}"]`) ?? shown("[data-new-chat]") ?? true
      );
    },
    cancelDelete: () => setToDelete(null),
    editingId,
    renaming,
    startRename: (conversation: ConversationSummaryDto) => setEditingId(conversation.id),
    cancelRename: () => setEditingId(null),
    rename,
    confirmDelete,
    retry: () => {
      setStatus("loading");
      setAttempt((n) => n + 1);
    },
  };
}
