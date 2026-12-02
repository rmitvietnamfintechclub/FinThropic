import type { Metadata } from "next";
import { UnansweredQuestions } from "@/components/admin/UnansweredQuestions";

export const metadata: Metadata = { title: "Unanswered questions | FinThropic Admin" };

export default function UnansweredPage() {
  return <UnansweredQuestions />;
}
