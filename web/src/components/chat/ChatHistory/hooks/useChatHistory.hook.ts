"use client";

import { useEffect, useState } from "react";
import { toast } from "@/common/ui/toast/toastStore";
import type { ConversationSummaryDto } from "@/contracts/conversations.dto";
import { useChatStore } from "@/stores/chat.store";
import { leaveIfSignedOut } from "@/utils/leaveIfSignedOut";
import { deleteConversation, listConversations } from "../services/chatHistory.service";

// State and event handlers of the history list. No JSX.

type Status = "loading" | "ready" | "failed";

export function useChatHistory() {
  const [items, setItems] = useState<ConversationSummaryDto[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [search, setSearch] = useState("");
  /** The conversation waiting for the delete to be confirmed. */
  const [toDelete, setToDelete] = useState<ConversationSummaryDto | null>(null);
  const [deleting, setDeleting] = useState(false);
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
      setToDelete(null);
      toast.show({
        id: "history",
        tone: "error",
        title: "We could not delete the conversation. Try again.",
        duration: 6000,
      });
    } finally {
      setDeleting(false);
    }
  }

  const wanted = search.trim().toLocaleLowerCase();

  return {
    status,
    total: items.length,
    items: wanted ? items.filter((i) => i.title.toLocaleLowerCase().includes(wanted)) : items,
    search,
    setSearch,
    activeId,
    show,
    toDelete,
    deleting,
    askDelete: setToDelete,
    cancelDelete: () => setToDelete(null),
    confirmDelete,
    retry: () => {
      setStatus("loading");
      setAttempt((n) => n + 1);
    },
  };
}
