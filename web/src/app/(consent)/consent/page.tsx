import type { Metadata } from "next";
import { ConsentNotice } from "@/components/accounts/ConsentNotice";

export const metadata: Metadata = { title: "Privacy notice | FinThropic" };

// Member area. Who may see this page is decided by the server (PBI-016.1 #108 and the layout of
// PBI-042.2 #126; locally by the temporary mock in proxy.ts). No header: the person reads the
// notice and decides.
export default function ConsentPage() {
  return (
    <main className="flex min-h-svh w-full flex-col items-center justify-center overflow-x-clip bg-white px-5 py-10 text-ink sm:px-8">
      <ConsentNotice />
    </main>
  );
}
