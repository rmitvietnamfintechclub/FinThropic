"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "@/common/ui/toast/toastStore";
import { HttpError } from "@/utils/http";
import { loadPage } from "@/utils/loadPage";
import { useProfileStore } from "../profile.store";
import { signOut } from "../services/profileMenu.service";

// State and event handlers of the profile button. No JSX.

export function useProfileMenu() {
  const account = useProfileStore((state) => state.account);
  const load = useProfileStore((state) => state.load);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const sending = useRef(false);

  useEffect(() => {
    void load();
  }, [load]);

  // Next.js keeps a page you leave. Reset on leaving.
  useEffect(
    () => () => {
      sending.current = false;
      setSigningOut(false);
      setSettingsOpen(false);
    },
    [],
  );

  async function leave() {
    if (sending.current) return;
    sending.current = true;
    setSigningOut(true);
    try {
      await signOut();
    } catch (error) {
      // 401 means there is no session left, which is what was asked for.
      if (!(error instanceof HttpError && error.status === 401)) {
        sending.current = false;
        setSigningOut(false);
        // The person stays: saying "signed out" when it may not be true is not safe.
        toast.show({
          id: "sign-out",
          tone: "error",
          title: "We could not sign you out. Try again.",
          duration: 0,
        });
        return;
      }
    }
    // A full load drops everything the chat held in memory.
    loadPage("/sign-in");
  }

  return {
    account,
    signingOut,
    leave,
    settingsOpen,
    setSettingsOpen: (open: boolean) => {
      setSettingsOpen(open);
      // A failed first load is tried again when settings are opened.
      if (open) void load();
    },
  };
}
