import type { Metadata } from "next";
import { PageTransition } from "@/common/ui/PageTransition";
import { AuditLog } from "@/components/audit/AuditLog";

export const metadata: Metadata = { title: "Audit log | FinThropic Admin" };

export default function AuditPage() {
  return (
    <PageTransition>
      <AuditLog />
    </PageTransition>
  );
}
