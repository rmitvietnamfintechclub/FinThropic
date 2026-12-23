import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/common/ui/toast/Toaster";
import { toast } from "@/common/ui/toast/toastStore";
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

/** Opens the menu of the "Sample question" row and picks one action. Gives back the menu button. */
async function choose(
  action: "Rename" | "Delete",
  list: Pick<typeof screen, "findByRole"> = screen,
) {
  const button = await list.findByRole("button", { name: "Actions for Sample question" });
  button.focus();
  fireEvent.click(button);
  fireEvent.click(await screen.findByRole("menuitem", { name: action }));
  return button;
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

  it("closes the drawer on leaving, such as through the Admin link in it", () => {
    reply(ONE);
    const { unmount } = render(<ChatHistory />);
    act(() => useChatStore.getState().setHistoryOpen(true));
    unmount();
    expect(useChatStore.getState().historyOpen).toBe(false);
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
    await choose("Delete");
    const dialog = await screen.findByRole("dialog");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.getByText("No conversations yet")).toBeInTheDocument());
    expect(fetchMock.mock.calls[1][1]?.method).toBe("DELETE");
  });
});

describe("ChatHistory search", () => {
  const TWO = list([
    { id: ID, title: "Sample question", updatedAt: "2026-12-01T00:00:00.000Z" },
    { id: ID.replace("5d", "6d"), title: "Club budget", updatedAt: "2026-12-01T00:00:00.000Z" },
  ]);

  it("opens from the header button with the focus, and Escape shows every chat again", async () => {
    reply(TWO);
    render(<ChatHistory />);
    const button = await screen.findByRole("button", { name: "Search chats" });
    expect(screen.queryByRole("searchbox")).toBeNull();

    fireEvent.click(button);
    const field = screen.getByRole("searchbox", { name: "Search conversations by title" });
    await waitFor(() => expect(field).toHaveFocus());
    fireEvent.change(field, { target: { value: "budget" } });
    expect(screen.queryByRole("button", { name: /^Sample question/ })).toBeNull();

    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.getByRole("button", { name: /^Sample question/ })).toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it.each([{ ctrlKey: true }, { metaKey: true }])("opens with %o and K", async (modifier) => {
    reply(TWO);
    render(<ChatHistory />);
    await screen.findByRole("button", { name: "Search chats" });
    fireEvent.keyDown(window, { key: "k", ...modifier });
    await waitFor(() => expect(screen.getByRole("searchbox")).toHaveFocus());
  });

  it("offers no search while there is nothing to search", async () => {
    reply(list([]));
    render(<ChatHistory />);
    await screen.findByText("No conversations yet");
    expect(screen.queryByRole("button", { name: "Search chats" })).toBeNull();
  });
});

describe("ChatHistory drawer on a phone or tablet", () => {
  beforeEach(() =>
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );
  afterEach(() => {
    useChatStore.getState().setHistoryOpen(false);
    useChatStore.getState().show(null);
  });

  it("returns the focus to Open sidebar when deleting the open conversation closes it", async () => {
    reply(ONE);
    act(() => useChatStore.getState().show(ID));
    render(<ChatHistory />);
    act(() => useChatStore.getState().setHistoryOpen(true));
    const drawer = await screen.findByRole("dialog", { name: "Chat history" });
    await choose("Delete", within(drawer));
    const question = await screen.findByRole("dialog", { name: "Delete conversation?" });
    fireEvent.click(within(question).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const [bar] = screen.getAllByRole("button", { name: "Open sidebar" });
    await waitFor(() => expect(bar).toHaveFocus());
  });

  it("returns the focus to Open sidebar when choosing a conversation closes it", async () => {
    reply(ONE);
    render(<ChatHistory />);
    act(() => useChatStore.getState().setHistoryOpen(true));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(await within(dialog).findByRole("button", { name: /^Sample question/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const [bar] = screen.getAllByRole("button", { name: "Open sidebar" });
    await waitFor(() => expect(bar).toHaveFocus());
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
    await choose("Delete");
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

describe("ChatHistory rename", () => {
  /** The list on GET; on PATCH, the row with the title that was sent, or the given failure. */
  function serve(failure?: number) {
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      if (init?.method !== "PATCH") return Response.json(ONE);
      if (failure) return Response.json({ error: "x" }, { status: failure });
      const { title } = JSON.parse(String(init.body));
      return Response.json({ id: ID, title, updatedAt: "2026-12-01T00:00:00.000Z" });
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }
  const patches = (fetchMock: ReturnType<typeof serve>) =>
    fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH");

  it("saves the new title with Enter and gives the focus back to the menu button", async () => {
    const fetchMock = serve();
    render(<ChatHistory />);
    await choose("Rename");
    const field = await screen.findByRole("textbox", { name: "Conversation title" });
    expect(field).toHaveValue("Sample question");
    await waitFor(() => expect(field).toHaveFocus());
    fireEvent.change(field, { target: { value: "  Budget notes " } });
    fireEvent.keyDown(field, { key: "Enter" });

    const button = await screen.findByRole("button", {
      name: "Actions for Budget notes",
    });
    expect(JSON.parse(String(patches(fetchMock)[0][1]?.body))).toEqual({ title: "Budget notes" });
    expect(screen.getByRole("button", { name: /^Budget notes/ })).toBeInTheDocument();
    await waitFor(() => expect(button).toHaveFocus());
  });

  it("cancels with Escape, and sends nothing for an empty or unchanged title", async () => {
    const fetchMock = serve();
    render(<ChatHistory />);
    await choose("Rename");
    let field = await screen.findByRole("textbox", { name: "Conversation title" });
    fireEvent.change(field, { target: { value: "Something else" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "Conversation title" })).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: /^Actions for/ })).toHaveFocus());

    for (const value of ["   ", "Sample question"]) {
      await choose("Rename");
      field = await screen.findByRole("textbox", { name: "Conversation title" });
      fireEvent.change(field, { target: { value } });
      fireEvent.keyDown(field, { key: "Enter" });
      await waitFor(() =>
        expect(screen.queryByRole("textbox", { name: "Conversation title" })).toBeNull(),
      );
    }
    expect(patches(fetchMock)).toHaveLength(0);
    expect(screen.getByRole("button", { name: /^Sample question/ })).toBeInTheDocument();
  });

  it("wraps a long title inside its outline and saves a pasted line break as a space", async () => {
    const fetchMock = serve();
    render(<ChatHistory />);
    await choose("Rename");
    const field = await screen.findByRole("textbox", { name: "Conversation title" });
    // A multi-line field, so a long title wraps instead of scrolling its start out of sight.
    expect(field.tagName).toBe("TEXTAREA");
    // The outline is inside the box, where the scrolling history list cannot clip it.
    expect(field.parentElement).toHaveClass("ring-inset");
    fireEvent.change(field, { target: { value: "Budget\nnotes" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await screen.findByRole("button", { name: /^Budget notes/ });
    expect(JSON.parse(String(patches(fetchMock)[0][1]?.body))).toEqual({ title: "Budget notes" });
  });

  it("saves when the field is left", async () => {
    const fetchMock = serve();
    render(<ChatHistory />);
    await choose("Rename");
    const field = await screen.findByRole("textbox", { name: "Conversation title" });
    fireEvent.change(field, { target: { value: "Left behind" } });
    fireEvent.blur(field);
    await screen.findByRole("button", { name: /^Left behind/ });
    expect(patches(fetchMock)).toHaveLength(1);
  });

  it("keeps the old title and says so when the rename fails", async () => {
    serve(503);
    toast.reset();
    render(
      <>
        <ChatHistory />
        <Toaster />
      </>,
    );
    await choose("Rename");
    const field = await screen.findByRole("textbox", { name: "Conversation title" });
    fireEvent.change(field, { target: { value: "Will fail" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await screen.findByText("We could not rename the conversation. Try again.");
    expect(screen.getByRole("button", { name: /^Sample question/ })).toBeInTheDocument();
  });
});

describe("ChatHistory focus after the delete question", () => {
  const OTHER = { id: "6d1f8e2a-3c4b-4a6d-9e7f-1a2b3c4d5e6f", title: "Other question" };
  const TWO = list([...ONE.items, { ...OTHER, updatedAt: "2026-12-01T00:00:00.000Z" }]);

  async function ask() {
    render(<ChatHistory />);
    const button = await choose("Delete");
    return { button, dialog: await screen.findByRole("dialog") };
  }

  it("returns to the button after Cancel", async () => {
    reply(TWO);
    const { button, dialog } = await ask();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(button).toHaveFocus());
  });

  it("keeps the focus on Delete while the delete runs", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>((_url, init) =>
        init?.method === "DELETE" ? new Promise(() => {}) : Promise.resolve(Response.json(TWO)),
      ),
    );
    const { dialog } = await ask();
    const remove = within(dialog).getByRole("button", { name: "Delete" });
    remove.focus();
    fireEvent.click(remove);
    const pending = await within(dialog).findByRole("button", { name: "Deleting…" });
    // A disabled button would drop the focus to the page.
    expect(pending).not.toBeDisabled();
    expect(pending).toHaveAttribute("aria-disabled", "true");
    expect(pending).toHaveFocus();
  });

  it("moves to New chat when the row, and its button, are gone", async () => {
    reply(TWO);
    const { dialog } = await ask();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    // The "New chat" of the list; the phone's top bar has one with the same name.
    await waitFor(() => expect(document.querySelector("[data-new-chat]")).toHaveFocus());
  });
});

describe("ChatHistory after a new chat and on server errors", () => {
  const NEW = "7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d";
  const AFTER = list([
    { id: NEW, title: "Brand new question", updatedAt: "2026-12-02T00:00:00.000Z" },
    { id: ID, title: "Sample question", updatedAt: "2026-12-01T00:00:00.000Z" },
  ]);

  it("shows a new conversation at the top once the chat asks for a new list", async () => {
    let body: object = ONE;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(body)),
    );
    render(<ChatHistory />);
    await screen.findByRole("button", { name: /^Sample question/ });

    body = AFTER;
    act(() => useChatStore.getState().refreshHistory());
    const first = await screen.findByRole("button", { name: /^Brand new question/ });
    const rows = screen.getAllByRole("listitem");
    expect(rows[0]).toContainElement(first);
  });

  function failWith(status: number) {
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) =>
      init?.method === "PATCH" || init?.method === "DELETE"
        ? Response.json({ error: "x" }, { status, headers: { "x-request-id": "req-77" } })
        : Response.json(ONE),
    );
    vi.stubGlobal("fetch", fetchMock);
    toast.reset();
    render(
      <>
        <ChatHistory />
        <Toaster />
      </>,
    );
  }
  const renameTo = async (value: string) => {
    await choose("Rename");
    const field = await screen.findByRole("textbox", { name: "Conversation title" });
    fireEvent.change(field, { target: { value } });
    fireEvent.keyDown(field, { key: "Enter" });
  };

  it("drops the row and says it is gone when a rename gets 404", async () => {
    failWith(404);
    await renameTo("Other title");
    await screen.findByText("This conversation no longer exists.");
    expect(screen.queryByRole("button", { name: /^Sample question/ })).toBeNull();
  });

  it("tells a bad title and a rate limit apart, with the request id", async () => {
    failWith(400);
    await renameTo("Other title");
    await screen.findByText("That title is not valid. Use 1 to 100 characters.");
    expect(screen.getByText("Request id: req-77")).toBeInTheDocument();
    cleanup();
    failWith(429);
    await renameTo("Other title");
    await screen.findByText("Too many requests. Wait a moment, then try again.");
  });

  it("drops the row when a delete gets 404, and keeps it on another error", async () => {
    failWith(503);
    const ask = async () => {
      await choose("Delete");
      fireEvent.click(
        within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }),
      );
    };
    await ask();
    await screen.findByText("We could not delete the conversation. Try again.");
    expect(screen.getByRole("button", { name: /^Sample question/ })).toBeInTheDocument();
    cleanup();
    failWith(404);
    await ask();
    await screen.findByText("This conversation no longer exists.");
    expect(screen.queryByRole("button", { name: /^Sample question/ })).toBeNull();
  });
});
