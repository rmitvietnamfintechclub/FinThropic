"use client";

import { useRef, useState } from "react";
import type { Confirmation } from "./Modal";

/** State for `<ConfirmDialog />`. The action itself reports success or failure. */
export function useConfirm() {
  const [request, setRequest] = useState<Confirmation | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  return {
    request,
    busy,
    ask: setRequest,
    onCancel: () => setRequest(null),
    onConfirm: () => {
      if (!request || running.current) return;
      running.current = true;
      setBusy(true);
      void request.run().finally(() => {
        running.current = false;
        setBusy(false);
        setRequest(null);
      });
    },
  };
}
