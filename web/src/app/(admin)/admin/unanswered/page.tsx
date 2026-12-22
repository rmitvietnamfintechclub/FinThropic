import type { Metadata } from "next";
import { PageTransition } from "@/common/ui/PageTransition";
import { UnansweredQuestions } from "@/components/admin/UnansweredQuestions";

export const metadata: Metadata = { title: "Unanswered questions | FinThropic Admin" };

export default function UnansweredPage() {
  return (
    <PageTransition>
      <UnansweredQuestions />
    </PageTransition>
  );
}
