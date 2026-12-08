import type { Metadata } from "next";
import { RosterImport } from "@/components/accounts/RosterImport";

export const metadata: Metadata = { title: "Import roster | FinThropic Admin" };

export default function AccountsImportPage() {
  return <RosterImport />;
}
