import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useChatStore } from "@/stores/chat.store";
import { ChatWindow } from "./index";

const { loadPage } = vi.hoisted(() => ({ loadPage: vi.fn() }));
vi.mock("@/utils/loadPage", () => ({ loadPage }));

const citation = (number: number, extra: object) => ({
  number,
  chunkId: `00000000-0000-4000-8000-00000000000${number}`,
  documentName: `Sample file ${number}`,
  ...extra,
});

const ANSWER = {
  text: "First fact [1]. Second fact [2].",
  citations: [citation(1, { page: 3 }), citation(2, { label: "section 4 Budget" })],
  outcome: "answered",
  requestId: "req-1",
};

function reply(response: () => Response) {
  const fetchMock = vi.fn<typeof fetch>(async () => response());
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "x-request-id": "req-9" } });

const stream = (...events: object[]) =>
  new Response(events.map((event) => `${JSON.stringify(event)}\n`).join(""), {
    headers: { "Content-Type": "application/x-ndjson" },
  });

/** A reply whose lines arrive when the test sends them, so the screen in between can be checked. */
function openStream() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (opened) => void (controller = opened) });
  const encoder = new TextEncoder();
  return {
    response: new Response(body, { headers: { "Content-Type": "application/x-ndjson" } }),
    send: (event: object) =>
      act(async () => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))),
    end: () => act(async () => controller.close()),
  };
}

const field = () => screen.getByLabelText("Your question");

function ask(question: string) {
  fireEvent.change(field(), { target: { value: question } });
  fireEvent.keyDown(field(), { key: "Enter" });
}

beforeEach(() => loadPage.mockClear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useChatStore.getState().closeCitation();
});

describe("ChatWindow", () => {
  it("sends nothing for an empty or blank question (TC2)", () => {
    const fetchMock = reply(() => json(ANSWER));
    render(<ChatWindow />);
    ask("");
    ask("   ");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not send while an input method is composing", () => {
    const fetchMock = reply(() => json(ANSWER));
    render(<ChatWindow />);
    fireEvent.change(field(), { target: { value: "Ban công nghệ" } });
    fireEvent.keyDown(field(), { key: "Enter", isComposing: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows the answer with citations [1] and [2], and opens a source", async () => {
    reply(() => json({ ...ANSWER, prompt: "never shown" }));
    render(<ChatWindow />);
    ask("What does the team do?");
    expect(screen.getByText("Searching club documents…")).toBeInTheDocument();
    const first = await screen.findByRole("button", { name: "[1] Sample file 1, page 3" });
    expect(
      screen.getByRole("button", { name: "[2] Sample file 2, section 4 Budget" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("never shown")).toBeNull();
    fireEvent.click(first);
    expect(useChatStore.getState().citation).toMatchObject({ number: 1 });
  });

  it("shows an answer that arrives whole at once, with its sources and no fade", async () => {
    reply(() => json({ ...ANSWER, text: "First paragraph.\n\nLast paragraph [1]." }));
    const { container } = render(<ChatWindow />);
    ask("What does the team do?");
    // The sources appear with the answer; no timer is advanced, so nothing is revealed later.
    await screen.findByRole("list", { name: "Sources" });
    expect(container.querySelectorAll(".chat-markdown p")[1]).toHaveTextContent("Last paragraph");
    expect(screen.getByRole("button", { name: "Helpful answer" })).toBeInTheDocument();
    expect(container.querySelector("[data-streaming]")).toBeNull();
  });

  it("never reads the answer as HTML", async () => {
    reply(() => json({ ...ANSWER, text: '<img src=x onerror="alert(1)">' }));
    const { container } = render(<ChatWindow />);
    ask("Hi");
    await screen.findByRole("list", { name: "Sources" });
    expect(container.querySelector("img")).toBeNull();
  });

  it("shows the not-available reply without sources", async () => {
    reply(() =>
      json({
        text: "Not in the documents.",
        citations: [],
        outcome: "not_available",
        requestId: "r",
      }),
    );
    render(<ChatWindow />);
    ask("Weather?");
    await screen.findByText(/Try rephrasing your question/);
    expect(screen.queryByRole("list", { name: "Sources" })).toBeNull();
  });

  it("shows a service error with the request id, not the not-found wording", async () => {
    reply(() => json({ error: "ai_unavailable", requestId: "req-9" }, 503));
    render(<ChatWindow />);
    ask("Hi");
    await screen.findByText("The assistant cannot answer right now. Try again.");
    expect(screen.getByText("Request ID: req-9")).toBeInTheDocument();
    expect(screen.queryByText(/in the club documents to answer/)).toBeNull();
  });

  it("shows the error state for a reply with a wrong shape", async () => {
    reply(() => json({ ...ANSWER, outcome: "maybe" }));
    render(<ChatWindow />);
    ask("Hi");
    await screen.findByText("Something went wrong. Try again.");
  });

  it("shows the text as it grows, then the final answer with its sources (#404, TC1)", async () => {
    const live = openStream();
    reply(() => live.response);
    const { container } = render(<ChatWindow />);
    ask("What does the team do?");
    const shown = () => container.querySelector(".chat-markdown")?.textContent;

    await live.send({ type: "delta", text: "First draft" });
    await waitFor(() => expect(shown()).toBe("First draft"));
    expect(screen.getByText("Writing the answer…")).toBeInTheDocument();

    await live.send({ type: "delta", text: " that grows" });
    await waitFor(() => expect(shown()).toBe("First draft that grows"));
    // Not checked yet: no sources, nothing to rate and nothing to copy.
    expect(screen.queryByRole("list", { name: "Sources" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Helpful answer" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy answer" })).toBeNull();

    await live.send({ type: "done", answer: ANSWER });
    await screen.findByRole("list", { name: "Sources" });
    expect(shown()).toBe(ANSWER.text);
    expect(screen.queryByText(/First draft/)).toBeNull();
    expect(screen.queryByText("Writing the answer…")).toBeNull();
    expect(container.querySelector("[data-streaming]")).toBeNull();
  });

  it("offers a retry when the stream ends after some text (#404, TC2)", async () => {
    const live = openStream();
    reply(() => live.response);
    render(<ChatWindow />);
    ask("Hi");
    await live.send({ type: "delta", text: "Half an answer" });
    await screen.findByText("Half an answer");
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();

    await live.end();
    await screen.findByRole("button", { name: "Retry" });
    expect(screen.getByText("Half an answer")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Sources" })).toBeNull();
  });

  it("keeps the partial text of a broken stream and retries", async () => {
    reply(() => stream({ type: "delta", text: "Half an answer" }));
    render(<ChatWindow />);
    ask("Hi");
    await screen.findByRole("button", { name: "Retry" });
    // Shown in the note, and announced to a screen reader.
    expect(
      screen.getAllByText("The connection was interrupted. This answer is incomplete."),
    ).toHaveLength(2);
    expect(screen.getByText("Half an answer")).toBeInTheDocument();

    reply(() => stream({ type: "delta", text: "All" }, { type: "done", answer: ANSWER }));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByRole("list", { name: "Sources" });
  });

  it("switches the question box off when chat is switched off", async () => {
    reply(() => json({ error: "not_found", requestId: "r" }, 404));
    render(<ChatWindow />);
    ask("Hi");
    await waitFor(() => expect(field()).toBeDisabled());
  });

  it("leaves for sign-in when the session has ended", async () => {
    reply(() => json({ error: "unauthenticated", requestId: "r" }, 401));
    render(<ChatWindow />);
    ask("Hi");
    await waitFor(() => expect(loadPage).toHaveBeenCalledWith("/sign-in"));
  });

  it("marks an answer as rated once the rating is saved", async () => {
    reply(() => json(ANSWER));
    render(<ChatWindow />);
    ask("Hi");
    const helpful = await screen.findByRole("button", { name: "Helpful answer" });
    reply(() => new Response(null, { status: 204 }));
    fireEvent.click(helpful);
    await screen.findByText("Feedback submitted");
    expect(helpful).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps the focus on the rating button that was pressed", async () => {
    reply(() => json(ANSWER));
    render(<ChatWindow />);
    ask("Hi");
    const helpful = await screen.findByRole("button", { name: "Helpful answer" });
    const fetchMock = reply(() => new Response(null, { status: 204 }));
    helpful.focus();
    fireEvent.click(helpful);
    await screen.findByText("Feedback submitted");
    // A disabled button drops the focus to the page; this one only says it is done.
    expect(helpful).not.toBeDisabled();
    expect(helpful).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByRole("button", { name: "Unhelpful answer" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("moves the focus to the conversation when Retry is pressed", async () => {
    reply(() => stream({ type: "delta", text: "Half an answer" }));
    render(<ChatWindow />);
    ask("Hi");
    const retry = await screen.findByRole("button", { name: "Retry" });
    reply(() => stream({ type: "done", answer: ANSWER }));
    retry.focus();
    fireEvent.click(retry);
    // The button goes away; the focus must not fall back to the page.
    expect(screen.getByRole("list", { name: "Conversation" })).toHaveFocus();
    await screen.findByRole("list", { name: "Sources" });
  });

  it("sends nothing while a saved conversation is still opening", async () => {
    const id = "5d1f8e2a-3c4b-4a6d-9e7f-1a2b3c4d5e6f";
    let open: (response: Response) => void = () => {};
    const fetchMock = vi.fn<typeof fetch>(() => new Promise((resolve) => (open = resolve)));
    vi.stubGlobal("fetch", fetchMock);
    render(<ChatWindow />);
    act(() => useChatStore.getState().show(id));

    ask("Too early");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(field()).toHaveValue("Too early");

    await act(async () =>
      open(
        Response.json({
          id,
          title: "Saved",
          turns: [{ question: "Saved question", answer: ANSWER, rating: null }],
        }),
      ),
    );
    await screen.findByText("Saved question");
    await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeEnabled());
  });
});

describe("ChatWindow conversation id", () => {
  const SAVED = "5d1f8e2a-3c4b-4a6d-9e7f-1a2b3c4d5e6f";
  const sentBodies = (fetchMock: ReturnType<typeof reply>) =>
    fetchMock.mock.calls
      .filter(([url]) => url === "/api/chat")
      .map(([, init]) => JSON.parse(String(init?.body)));

  afterEach(() => act(() => useChatStore.getState().show(null)));

  it("keeps the id of a new chat, sends it with the next question and updates the history", async () => {
    const fetchMock = reply(() => json({ ...ANSWER, conversationId: SAVED }));
    const before = useChatStore.getState().historyVersion;
    render(<ChatWindow />);

    ask("First question");
    await screen.findByRole("list", { name: "Sources" });
    expect(sentBodies(fetchMock)[0]).toEqual({ question: "First question" });
    expect(useChatStore.getState().activeId).toBe(SAVED);
    expect(useChatStore.getState().historyVersion).toBeGreaterThan(before);

    ask("Second question");
    await waitFor(() => expect(sentBodies(fetchMock)).toHaveLength(2));
    expect(sentBodies(fetchMock)[1]).toEqual({
      question: "Second question",
      conversationId: SAVED,
    });
  });

  it("starts a new conversation again after New chat", async () => {
    const fetchMock = reply(() => json({ ...ANSWER, conversationId: SAVED }));
    render(<ChatWindow />);
    ask("First question");
    await screen.findByRole("list", { name: "Sources" });

    act(() => useChatStore.getState().show(null));
    ask("Another topic");
    await waitFor(() => expect(sentBodies(fetchMock)).toHaveLength(2));
    expect(sentBodies(fetchMock)[1]).toEqual({ question: "Another topic" });
  });

  it("says so when the conversation was deleted elsewhere, and offers a new chat", async () => {
    reply(() => json({ error: "not_found" }, 404));
    const before = useChatStore.getState().historyVersion;
    render(<ChatWindow />);
    act(() => useChatStore.getState().show(SAVED));
    await screen.findByText("This conversation no longer exists.");
    expect(useChatStore.getState().historyVersion).toBeGreaterThan(before);
    fireEvent.click(screen.getByRole("button", { name: "Start a new chat" }));
    await waitFor(() => expect(useChatStore.getState().activeId).toBeNull());
    expect(screen.queryByText("This conversation no longer exists.")).toBeNull();
  });
});
