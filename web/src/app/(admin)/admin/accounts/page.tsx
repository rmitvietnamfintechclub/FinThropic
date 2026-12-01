import type { Metadata } from "next";
import { AccountManager } from "@/components/accounts/AccountManager";

export const metadata: Metadata = { title: "Accounts | FinThropic Admin" };

export default function AccountsPage() {
  return <AccountManager />;
}
