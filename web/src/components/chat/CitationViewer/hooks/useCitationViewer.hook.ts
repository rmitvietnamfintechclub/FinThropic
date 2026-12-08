"use client";

import { useEffect, useState } from "react";
import type { CitationSourceDto } from "@/contracts/citations.dto";
import { useChatStore } from "@/stores/chat.store";
import { HttpError } from "@/utils/http";
import { leaveIfSignedOut } from "@/utils/leaveIfSignedOut";
import { getCitationSource } from "../services/citationViewer.service";

// State and event handlers of the source panel. No JSX.

interface Loaded {
  /** Which request this belongs to, so an older source is never shown for a newer citation. */
  key: string;
  source: CitationSourceDto | null;
  /** No route opens sources yet (501). */
  unsupported?: boolean;
}

export function useCitationViewer() {
  const citation = useChatStore((state) => state.citation);
  const close = useChatStore((state) => state.closeCitation);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const chunkId = citation?.chunkId;
  const key = `${chunkId}:${attempt}`;

  useEffect(() => {
    if (!chunkId) return;
    let stale = false;
    getCitationSource(chunkId).then(
      (source) => {
        if (!stale) setLoaded({ key: `${chunkId}:${attempt}`, source });
      },
      (error: unknown) => {
        if (stale || leaveIfSignedOut(error)) return;
        const unsupported = error instanceof HttpError && error.status === 501;
        setLoaded({ key: `${chunkId}:${attempt}`, source: null, unsupported });
      },
    );
    return () => {
      stale = true;
      // Forget it on closing: the next opening must ask the server again.
      setLoaded(null);
    };
  }, [chunkId, attempt]);

  const current = loaded?.key === key ? loaded : null;

  return {
    citation,
    close,
    status: !current
      ? ("loading" as const)
      : current.source
        ? ("ready" as const)
        : ("failed" as const),
    source: current?.source ?? null,
    unsupported: current?.unsupported ?? false,
    retry: () => setAttempt((n) => n + 1),
  };
}
