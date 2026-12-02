"use client";

import { useRef, useState } from "react";
import { toast } from "@/common/ui/toast/toastStore";
import {
  ROSTER_MAX_CHARACTERS,
  type RosterPreviewDto,
  type RosterResultDto,
} from "@/contracts/accounts.dto";
import { HttpError } from "@/utils/http";
import { leaveIfSignedOut } from "@/utils/leaveIfSignedOut";
import { previewRoster, saveRoster } from "../services/rosterImport.service";

// State and event handlers of the roster import. No JSX.

export type RosterStep =
  | { name: "choose" }
  | { name: "preview"; fileName: string; csv: string; preview: RosterPreviewDto }
  | { name: "saved"; result: RosterResultDto };

const say = (title: string) => toast.show({ id: "roster", tone: "error", title, duration: 6000 });

export function useRosterImport() {
  const [step, setStep] = useState<RosterStep>({ name: "choose" });
  const [busy, setBusy] = useState(false);
  const working = useRef(false);

  async function run(task: () => Promise<void>, failed: string) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      await task();
    } catch (error) {
      if (!leaveIfSignedOut(error)) {
        say(
          error instanceof HttpError && error.status === 400
            ? "The file needs the columns name, email and role."
            : failed,
        );
      }
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  function choose(file: File | undefined) {
    if (!file) return;
    // The upload format is open (PBI-031). The local mock reads CSV text only.
    if (!file.name.toLowerCase().endsWith(".csv")) {
      return say(
        file.name.toLowerCase().endsWith(".xlsx")
          ? "Excel files are not supported yet. Save the sheet as CSV."
          : "Choose a .csv file.",
      );
    }
    void run(async () => {
      const csv = await file.text();
      if (!csv.trim() || csv.length > ROSTER_MAX_CHARACTERS) {
        return say(csv.trim() ? "The file is too large." : "The file is empty.");
      }
      setStep({ name: "preview", fileName: file.name, csv, preview: await previewRoster(csv) });
    }, "We could not read this file. Try again.");
  }

  function save() {
    if (step.name !== "preview") return;
    void run(
      async () => setStep({ name: "saved", result: await saveRoster(step.csv) }),
      "We could not save the accounts. Try again.",
    );
  }

  return { step, busy, choose, save, startOver: () => setStep({ name: "choose" }) };
}
