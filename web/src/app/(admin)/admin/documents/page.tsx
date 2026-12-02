import type { Metadata } from "next";
import { DocumentManager } from "@/components/documents/DocumentManager";

export const metadata: Metadata = { title: "Documents | FinThropic Admin" };

export default function DocumentsPage() {
  return <DocumentManager />;
}
