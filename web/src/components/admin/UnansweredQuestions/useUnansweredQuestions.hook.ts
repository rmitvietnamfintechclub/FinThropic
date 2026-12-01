"use client";

import { useState } from "react";
import { useLoad } from "@/hooks/useLoad";
import { listUnanswered } from "./unansweredQuestions.service";

// State and event handlers of the unanswered questions screen. No JSX.

export function useUnansweredQuestions() {
  const [page, setPage] = useState(1);
  const list = useLoad(() => listUnanswered(page), String(page));
  return { list, setPage };
}
