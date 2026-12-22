import type { Metadata } from "next";
import { PageTransition } from "@/common/ui/PageTransition";
import { RosterImport } from "@/components/accounts/RosterImport";

export const metadata: Metadata = { title: "Import roster | FinThropic Admin" };

export default function AccountsImportPage() {
  return (
    <PageTransition>
      <RosterImport />
    </PageTransition>
  );
}
