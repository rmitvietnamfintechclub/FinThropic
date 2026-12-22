import type { Metadata } from "next";
import { PageTransition } from "@/common/ui/PageTransition";
import { AccountManager } from "@/components/accounts/AccountManager";

export const metadata: Metadata = { title: "Accounts | FinThropic Admin" };

export default function AccountsPage() {
  return (
    <PageTransition>
      <AccountManager />
    </PageTransition>
  );
}
