import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/common/ui/toast/Toaster";
import { toast } from "@/common/ui/toast/toastStore";
import { Markdown } from "./Markdown";

const SOURCE = ["Before.", "", "```ts", "const a = 1;", "const b = 2;", "```"].join("\n");

afterEach(() => {
  cleanup();
  toast.reset();
  vi.unstubAllGlobals();
});

function renderCode() {
  render(
    <>
      <Markdown source={SOURCE} />
      <Toaster />
    </>,
  );
}

describe("code block copy", () => {
  it("copies only the code and says so", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    renderCode();
    fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    await screen.findByText("Code copied.");
    expect(writeText).toHaveBeenCalledWith("const a = 1;\nconst b = 2;");
  });

  it("says when the clipboard refuses", async () => {
    vi.stubGlobal("navigator", {
      ...navigator,
      clipboard: { writeText: vi.fn(async () => Promise.reject(new Error("denied"))) },
    });
    renderCode();
    fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    await screen.findByText("Could not copy the code");
  });

  it("says so when the page has no clipboard", async () => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: undefined });
    renderCode();
    fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    await screen.findByText("Could not copy the code");
  });
});
