import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/common/ui/toast/Toaster";
import { toast } from "@/common/ui/toast/toastStore";
import { ContractError } from "@/utils/http";
import { ConsentNotice } from ".";
import { acceptNotice } from "./services/consentNotice.service";
import { DECLINED_MESSAGE, SIGN_OUT_UNCONFIRMED } from "./hooks/useConsentNotice.hook";
import { DRAFT_LABEL, NOTICE_IS_DRAFT } from "./noticeContent";

// `replace` is the router (declining); `loadPage` is a fresh page load (accepting).
const { replace, loadPage } = vi.hoisted(() => ({ replace: vi.fn(), loadPage: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("@/utils/loadPage", () => ({ loadPage }));

const ACCEPTED = { consentAt: "2026-12-01T09:00:00.000Z", role: "member" };

/** Answers each route with its own status and body, and records what was called. */
function answer(routes: Record<string, [number, unknown?]>) {
  const fetchMock = vi.fn((path: string, _init?: RequestInit) => {
    const [status, body] = routes[path] ?? [404, {}];
    return Promise.resolve(
      new Response(status === 204 ? null : JSON.stringify(body ?? {}), { status }),
    );
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const renderNotice = () =>
  render(
    <>
      <ConsentNotice />
      <Toaster />
    </>,
  );
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

afterEach(() => {
  cleanup();
  toast.reset();
  replace.mockClear();
  loadPage.mockClear();
  vi.unstubAllGlobals();
});

describe("ConsentNotice", () => {
  it("labels the text as a draft until it is approved and offers exactly Decline and Accept", () => {
    renderNotice();
    expect(screen.getByRole("heading", { level: 1 }).textContent?.trim()).toBe("Privacy notice");
    // The approver's change sets NOTICE_IS_DRAFT to false and updates this test: the label goes.
    expect(NOTICE_IS_DRAFT).toBe(true);
    expect(screen.getByText(DRAFT_LABEL)).toBeInTheDocument();
    expect(screen.queryByText(/placeholder|sample text/i)).toBeNull();
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Decline",
      "Accept",
    ]);
  });

  it("says what is stored, why, where, for how long and who can see it (#109 AC1)", () => {
    renderNotice();
    const region = screen.getByRole("region", { name: "Privacy notice text" });
    const titles = within(region)
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent);
    expect(titles).toEqual([
      "What we store",
      "Why we store it",
      "Where it is processed",
      "How long we keep it",
      "Who can see it",
      "Your choice",
    ]);
    const text = region.textContent ?? "";
    for (const stored of [
      "name",
      "email",
      "role",
      "questions",
      "answers",
      "ID",
      "tokens",
      "cost",
    ]) {
      expect(text).toContain(stored);
    }
    expect(text).toContain("6 months");
    expect(text).toContain("Supabase");
    expect(text).toContain("Gemini");
    expect(text).toContain("OpenAI");
    expect(text).toContain("You see your own conversations");
    expect(text).toContain("They do not see your questions or the answers");
  });

  it.each([
    ["member", "/chat"],
    ["ebmb", "/chat"],
    ["admin", "/admin"],
  ])("saves a %s's accept and opens %s with a fresh load", async (role, home) => {
    const fetchMock = answer({ "/api/consent": [200, { ...ACCEPTED, role }] });
    renderNotice();
    press("Accept");
    await waitFor(() => expect(loadPage).toHaveBeenCalledWith(home));
    expect(fetchMock.mock.calls[0][1]?.method).toBe("POST");
  });

  it("stays on the notice when the accept cannot be saved", async () => {
    answer({ "/api/consent": [500] });
    renderNotice();
    press("Accept");
    expect(await screen.findByText(/We could not save your choice/)).toBeInTheDocument();
    expect(loadPage).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Accept" })).toBeEnabled();
  });

  it("signs out a person who declines and returns them to sign-in, without accepting", async () => {
    const fetchMock = answer({ "/api/auth/sign-out": [204] });
    renderNotice();
    press("Decline");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sign-in"));
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(["/api/auth/sign-out"]);
    expect(screen.getByText(DECLINED_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByText(SIGN_OUT_UNCONFIRMED)).toBeNull();
  });

  it("still returns to sign-in when sign-out fails, and says it was not confirmed", async () => {
    answer({});
    renderNotice();
    press("Decline");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sign-in"));
    expect(screen.getByText(SIGN_OUT_UNCONFIRMED)).toBeInTheDocument();
  });

  it("sends one request however often a button is pressed", async () => {
    const fetchMock = answer({ "/api/consent": [200, ACCEPTED] });
    renderNotice();
    press("Accept");
    fireEvent.click(screen.getByRole("button", { name: /Saving/ }));
    await waitFor(() => expect(loadPage).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("consent service", () => {
  it("drops a field the contract does not name and rejects a wrong type", async () => {
    answer({ "/api/consent": [200, { ...ACCEPTED, token: "must-not-pass-through" }] });
    await expect(acceptNotice()).resolves.toEqual(ACCEPTED);
    answer({ "/api/consent": [200, { ...ACCEPTED, consentAt: 5 }] });
    await expect(acceptNotice()).rejects.toBeInstanceOf(ContractError);
  });
});
