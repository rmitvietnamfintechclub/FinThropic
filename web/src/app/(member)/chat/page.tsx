import type { Metadata } from "next";
import { AppearanceScope } from "@/common/ui/appearance/AppearanceScope";
import { ProfileMenu } from "@/components/accounts/ProfileMenu";
import { ChatHistory } from "@/components/chat/ChatHistory";
import { ChatWindow } from "@/components/chat/ChatWindow";
import { CitationViewer } from "@/components/chat/CitationViewer";

export const metadata: Metadata = { title: "Chat | FinThropic" };

// Member area. The layout of this route group will check the role on the server (PBI-042.2;
// locally the temporary mock in proxy.ts). The page fills the screen: only the lists scroll.
// `relative` keeps the screen-reader-only labels of a long list inside it, so the page never scrolls.
export default function ChatPage() {
  return (
    <div className="relative flex h-svh flex-col overflow-hidden bg-surface text-ink lg:flex-row">
      {/* This page follows the look chosen in Settings. */}
      <AppearanceScope />
      {/* The page hands the profile button to the sidebar: a package never imports another. */}
      <ChatHistory
        account={<ProfileMenu adminLink />}
        compactAccount={<ProfileMenu compact adminLink />}
      />
      <main className="flex min-h-0 min-w-0 flex-1">
        <ChatWindow />
        <CitationViewer />
      </main>
    </div>
  );
}
