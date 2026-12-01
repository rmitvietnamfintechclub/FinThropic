import { create } from "zustand";
import type { AccountDto } from "@/contracts/accounts.dto";
import { getAccount } from "./services/profileMenu.service";

// The signed-in person, shared by every copy of the profile button (sidebar, closed strip and
// drawer), so it is asked for once and a new name shows everywhere. Used by this package only.

interface ProfileState {
  account: AccountDto | null;
  status: "idle" | "loading" | "ready" | "failed";
  load: () => Promise<void>;
  setAccount: (account: AccountDto) => void;
}

export const useProfileStore = create<ProfileState>((set, get) => ({
  account: null,
  status: "idle",
  load: async () => {
    if (get().status === "loading" || get().status === "ready") return;
    set({ status: "loading" });
    try {
      set({ account: await getAccount(), status: "ready" });
    } catch {
      set({ status: "failed" });
    }
  },
  setAccount: (account) => set({ account, status: "ready" }),
}));
