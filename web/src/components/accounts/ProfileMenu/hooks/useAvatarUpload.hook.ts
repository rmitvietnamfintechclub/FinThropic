"use client";

import { useRef, useState } from "react";
import { toast } from "@/common/ui/toast/toastStore";
import { AVATAR_SOURCE_MAX_BYTES, AVATAR_SOURCE_TYPES } from "@/contracts/accounts.dto";
import { leaveIfSignedOut } from "@/utils/leaveIfSignedOut";
import { useProfileStore } from "../profile.store";
import { removeAvatar, uploadAvatar } from "../services/profileMenu.service";
import { resizeAvatar } from "../resizeAvatar";

// State and event handlers of the profile photo. No JSX.

const say = (tone: "success" | "error", title: string) =>
  toast.show({ id: "avatar", tone, title, duration: tone === "success" ? 4000 : 6000 });

export function useAvatarUpload() {
  const setAccount = useProfileStore((state) => state.setAccount);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const working = useRef(false);

  async function run(kind: "upload" | "remove", task: () => Promise<void>, failed: string) {
    if (working.current) return;
    working.current = true;
    setBusy(kind);
    try {
      await task();
    } catch (error) {
      if (!leaveIfSignedOut(error)) say("error", failed);
    } finally {
      working.current = false;
      setBusy(null);
    }
  }

  function choose(file: File | undefined) {
    if (!file) return;
    if (!(AVATAR_SOURCE_TYPES as readonly string[]).includes(file.type)) {
      return say("error", "Choose a JPG, PNG or WebP picture.");
    }
    if (file.size > AVATAR_SOURCE_MAX_BYTES) {
      return say("error", "Choose a picture smaller than 5 MB.");
    }
    void run(
      "upload",
      async () => {
        let image: string;
        try {
          image = await resizeAvatar(file);
        } catch {
          return say("error", "We could not read this picture. Choose another one.");
        }
        setAccount(await uploadAvatar(image));
        say("success", "Photo updated.");
      },
      "We could not upload your photo. Try again.",
    );
  }

  function remove() {
    void run(
      "remove",
      async () => {
        setAccount(await removeAvatar());
        say("success", "Photo removed.");
      },
      "We could not remove your photo. Try again.",
    );
  }

  return { busy, choose, remove };
}
