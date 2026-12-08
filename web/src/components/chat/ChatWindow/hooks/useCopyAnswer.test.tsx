import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/common/ui/toast/Toaster";
import { toast } from "@/common/ui/toast/toastStore";
import type { ChatAnswerDto } from "@/contracts/chat.dto";
import { AnswerView } from "../sub-components/AnswerView";
import { answerAsText } from "./useCopyAnswer.hook";

const ANSWER = {
  requestId: "r1",
  outcome: "answered",
  text: "The team **looks after** the tools [1] and events [2].",
  citations: [
    { number: 1, chunkId: "c1", documentName: "Handbook.pdf", page: 12 },
    { number: 2, chunkId: "c2", documentName: "Charter.docx", page: null, label: "section 4.2" },
  ],
} as unknown as ChatAnswerDto;

afterEach(() => {
  cleanup();
  toast.reset();
  vi.unstubAllGlobals();
});

function renderAnswer() {
  return render(
    <>
      <AnswerView
        answer={ANSWER}
        rating={null}
        ratingPending={false}
        onCite={() => {}}
        onRate={() => {}}
      />
      <Toaster />
    </>,
  );
}

describe("copy answer", () => {
  it("keeps the Markdown and lists the sources under it", () => {
    expect(answerAsText(ANSWER)).toBe(
      "The team **looks after** the tools [1] and events [2].\n\nSources:\n" +
        "[1] Handbook.pdf, page 12\n[2] Charter.docx, section 4.2",
    );
    expect(answerAsText({ ...ANSWER, citations: [] })).toBe(ANSWER.text);
  });

  it("copies the answer and says so", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    renderAnswer();
    fireEvent.click(screen.getByRole("button", { name: "Copy answer" }));
    await screen.findByText("Answer copied.");
    expect(writeText).toHaveBeenCalledWith(answerAsText(ANSWER));
  });

  it("says when the clipboard refuses", async () => {
    vi.stubGlobal("navigator", {
      ...navigator,
      clipboard: { writeText: vi.fn(async () => Promise.reject(new Error("denied"))) },
    });
    renderAnswer();
    fireEvent.click(screen.getByRole("button", { name: "Copy answer" }));
    await waitFor(() =>
      expect(
        screen.getByText("We could not copy the answer. Select the text and copy it instead."),
      ).toBeInTheDocument(),
    );
  });
});
