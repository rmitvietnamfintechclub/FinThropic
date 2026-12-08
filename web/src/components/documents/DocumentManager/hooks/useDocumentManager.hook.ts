"use client";

import { useEffect, useState } from "react";
import { useConfirm } from "@/common/ui/data/useConfirm";
import { toast } from "@/common/ui/toast/toastStore";
import type { AccessLevelDto, DocumentDto } from "@/contracts/documents.dto";
import { useDebounced } from "@/hooks/useDebounced";
import { useLoad } from "@/hooks/useLoad";
import { pageToGoBackTo } from "@/utils/lastPage";
import { leaveIfSignedOut } from "@/utils/leaveIfSignedOut";
import {
  deleteDocument,
  listDocuments,
  reclassifyDocument,
  retryDocument,
  type DocumentFilters,
} from "../services/documentManager.service";

// State and event handlers of the documents screen. No JSX.

const NO_FILTERS: DocumentFilters = {
  search: "",
  status: "",
  accessLevel: "",
  versions: "current",
  page: 1,
};

export const LEVEL_NAMES: Record<AccessLevelDto, string> = { member: "Member", ebmb: "EBMB" };

/** While a file is still being indexed, the list asks again this often. */
const REFRESH_MS = 2000;

export function useDocumentManager() {
  const [filters, setFilters] = useState(NO_FILTERS);
  const search = useDebounced(filters.search);
  const query = { ...filters, search };
  const list = useLoad(async () => {
    const result = await listDocuments(query);
    const back = pageToGoBackTo(result);
    // Only if the screen is still on that page.
    if (back) setFilters((all) => (all.page === result.page ? { ...all, page: back } : all));
    return result;
  }, JSON.stringify(query));
  const confirm = useConfirm();

  const unfinished = list.data?.items.some(
    (item) => item.status === "uploading" || item.status === "processing",
  );
  const { reload, status } = list;
  useEffect(() => {
    if (!unfinished || status !== "ready") return;
    const timer = setTimeout(reload, REFRESH_MS);
    return () => clearTimeout(timer);
    // `reload` is new on every render but always does the same thing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unfinished, status]);

  async function act(run: () => Promise<unknown>, done: string, failed: string) {
    try {
      await run();
      toast.show({ id: "documents", tone: "success", title: done, duration: 4000 });
    } catch (error) {
      if (leaveIfSignedOut(error)) return;
      toast.show({ id: "documents", tone: "error", title: failed, duration: 6000 });
    }
    list.reload();
  }

  return {
    list,
    filters,
    /** Changing a filter goes back to the first page. */
    filter: (change: Partial<DocumentFilters>) =>
      setFilters((all) => ({ ...all, page: 1, ...change })),
    filtered: Boolean(filters.search || filters.status || filters.accessLevel),
    confirm,
    askReclassify(document: DocumentDto) {
      const next: AccessLevelDto = document.accessLevel === "member" ? "ebmb" : "member";
      confirm.ask({
        title: `Change access to ${LEVEL_NAMES[next]}?`,
        description:
          next === "member"
            ? `Every club member will be able to get answers from “${document.name}”. This can take up to a minute.`
            : `Only EBMB members and Admins will get answers from “${document.name}”. This can take up to a minute.`,
        action: "Change access",
        run: () =>
          act(
            () => reclassifyDocument(document.id, next),
            `Access changed to ${LEVEL_NAMES[next]}.`,
            "We could not change the access level. Try again.",
          ),
      });
    },
    askDelete(document: DocumentDto) {
      confirm.ask({
        title: "Delete document?",
        description: `“${document.name}” will no longer be used in any answer. This action cannot be undone.`,
        action: "Delete document",
        destructive: true,
        run: () =>
          act(
            () => deleteDocument(document.id),
            "Document deleted.",
            "We could not delete the document. Try again.",
          ),
      });
    },
    retry: (document: DocumentDto) =>
      void act(
        () => retryDocument(document.id),
        "Retry started.",
        "We could not retry this file. Try again.",
      ),
  };
}
