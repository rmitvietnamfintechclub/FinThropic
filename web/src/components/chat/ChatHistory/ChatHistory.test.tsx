import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useChatStore } from "@/stores/chat.store";
import { ChatHistory } from "./index";

const { loadPage } = vi.hoisted(() => ({ loadPage: vi.fn() }));
vi.mock("@/utils/loadPage", () => ({ loadPage }));

const ID = "5d1f8e2a-3c4b-4a6d-9e7f-1a2b3c4d5e6f";
const list = (items: object[]) => ({ items, page: 1, pageSize: 100, total: items.length });
const ONE = list([{ id: ID, title: "Sample question", updatedAt: "2026-12-01T00:00:00.000Z" }]);

function reply(first: object) {
  const fetchMock = vi.fn<typeof fetch>(async (_url, init) =>
    init?.method === "DELETE" ? new Response(null, { status: 204 }) : Response.json(first),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ChatHistory", () => {
  it("shows the empty state", async () => {
    reply(list([]));
    render(<ChatHistory />);
    await screen.findByText("No conversations yet");
  });

  it("reopens a conversation", async () => {
    reply(ONE);
    render(<ChatHistory />);
    fireEvent.click(await screen.findByRole("button", { name: /^Sample question/ }));
    expect(useChatStore.getState().request.id).toBe(ID);
  });

  it("deletes only after the delete is confirmed", async () => {
    const fetchMock = reply(ONE);
    render(<ChatHistory />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Delete conversation: Sample question" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.getByText("No conversations yet")).toBeInTheDocument());
    expect(fetchMock.mock.calls[1][1]?.method).toBe("DELETE");
  });
});

describe("ChatHistory with an ended session", () => {
  const ended = () => Response.json({ error: "unauthenticated" }, { status: 401 });

  it("opens sign-in when the list is refused", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ended()),
    );
    render(<ChatHistory />);
    await waitFor(() => expect(loadPage).toHaveBeenCalledWith("/sign-in"));
  });

  it("opens sign-in when a delete is refused", async () => {
    loadPage.mockClear();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (_url, init) =>
        init?.method === "DELETE" ? ended() : Response.json(ONE),
      ),
    );
    render(<ChatHistory />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Delete conversation: Sample question" }),
    );
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }),
    );
    await waitFor(() => expect(loadPage).toHaveBeenCalledWith("/sign-in"));
  });
});

describe("ChatHistory open conversation", () => {
  const OTHER = "7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d";
  const TWO = list([
    { id: ID, title: "Sample question", updatedAt: "2026-12-01T00:00:00.000Z" },
    { id: OTHER, title: "Other question", updatedAt: "2026-11-30T00:00:00.000Z" },
  ]);
  const row = (name: RegExp) => screen.getByRole("button", { name }).closest("li")!;

  it("puts the gold marker behind the open one and dims the others", async () => {
    reply(TWO);
    useChatStore.getState().show(null);
    const { container } = render(<ChatHistory />);
    await screen.findByRole("button", { name: /^Other question/ });
    expect(container.querySelector("[data-marker]")).toBeNull();
    expect(row(/^Other question/).className).not.toContain("opacity-80");

    fireEvent.click(screen.getByRole("button", { name: /^Sample question/ }));
    const marker = container.querySelector("[data-marker]");
    expect(marker).toHaveAttribute("aria-hidden");
    // It appears in place; only a later switch slides it.
    expect(marker!.className).not.toContain("transition");
    expect(screen.getByRole("button", { name: /^Sample question/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(row(/^Sample question/).className).not.toContain("opacity-80");
    expect(row(/^Other question/).className).toContain("opacity-80");

    fireEvent.click(screen.getByRole("button", { name: /^Other question/ }));
    expect(row(/^Sample question/).className).toContain("opacity-80");
    expect(row(/^Other question/).className).not.toContain("opacity-80");
  });

  it("drops the marker and the dimming on New chat", async () => {
    reply(TWO);
    useChatStore.getState().show(ID);
    const { container } = render(<ChatHistory />);
    await screen.findByRole("button", { name: /^Other question/ });
    expect(container.querySelector("[data-marker]")).not.toBeNull();
    fireEvent.click(container.querySelector("[data-new-chat]")!);
    expect(container.querySelector("[data-marker]")).toBeNull();
    expect(row(/^Other question/).className).not.toContain("opacity-80");
  });
});

describe("ChatHistory focus after the delete question", () => {
  const OTHER = { id: "6d1f8e2a-3c4b-4a6d-9e7f-1a2b3c4d5e6f", title: "Other question" };
  const TWO = list([...ONE.items, { ...OTHER, updatedAt: "2026-12-01T00:00:00.000Z" }]);

  async function ask() {
    render(<ChatHistory />);
    const button = await screen.findByRole("button", {
      name: "Delete conversation: Sample question",
    });
    button.focus();
    fireEvent.click(button);
    return { button, dialog: await screen.findByRole("dialog") };
  }

  it("returns to the button after Cancel", async () => {
    reply(TWO);
    const { button, dialog } = await ask();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(button).toHaveFocus());
  });

  it("moves to New chat when the row, and its button, are gone", async () => {
    reply(TWO);
    const { dialog } = await ask();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    // The "New chat" of the list; the phone's top bar has one with the same name.
    await waitFor(() => expect(document.querySelector("[data-new-chat]")).toHaveFocus());
  });
});
