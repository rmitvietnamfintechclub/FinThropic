import type { Metadata } from "next";
import { PageTransition } from "@/common/ui/PageTransition";
import { DocumentManager } from "@/components/documents/DocumentManager";

export const metadata: Metadata = { title: "Documents | FinThropic Admin" };

export default function DocumentsPage() {
  return (
    <PageTransition>
      <DocumentManager />
    </PageTransition>
  );
}
