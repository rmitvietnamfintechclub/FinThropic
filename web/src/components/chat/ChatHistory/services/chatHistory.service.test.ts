import { afterEach, describe, expect, it, vi } from "vitest";
import { ContractError, HttpError } from "@/utils/http";
import { deleteConversation, listConversations } from "./chatHistory.service";

// Contract test of the service: what arrives is parsed, so an unknown field is dropped and a
// wrong type is rejected.

const reply = (body: unknown, status = 200) => {
  const fetchMock = vi.fn<typeof fetch>(async () =>
    status === 204 ? new Response(null, { status }) : Response.json(body, { status }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};
afterEach(() => vi.unstubAllGlobals());

const CASES = [
  [
    "listConversations",
    () => listConversations(),
    {
      items: [
        {
          id: "5d1f8e2a-3c4b-4a6d-9e7f-1a2b3c4d5e6f",
          title: "Saved",
          updatedAt: "2026-12-01T00:00:00.000Z",
        },
      ],
      page: 1,
      pageSize: 100,
      total: 1,
    },
    { total: "1" },
  ],
] as const;

describe("history service", () => {
  it.each(CASES)(
    "%s drops an unknown field and rejects a wrong type",
    async (_name, call, good, bad) => {
      reply({ ...good, secret: "never kept" });
      await expect(call()).resolves.not.toHaveProperty("secret");
      reply({ ...good, ...bad });
      await expect(call()).rejects.toBeInstanceOf(ContractError);
    },
  );

  it.each([
    ["deleteConversation", () => deleteConversation("abc"), "DELETE", "/api/conversations/abc"],
  ] as const)(
    "%s calls its route, and only a 204 counts as done",
    async (_name, call, method, url) => {
      const fetchMock = reply(null, 204);
      await expect(call()).resolves.toBeNull();
      expect(fetchMock.mock.calls[0][0]).toBe(url);
      expect(fetchMock.mock.calls[0][1]?.method).toBe(method);
      reply({ error: "ai_unavailable" }, 503);
      await expect(call()).rejects.toBeInstanceOf(HttpError);
      reply({ unexpected: true });
      await expect(call()).rejects.toBeInstanceOf(ContractError);
    },
  );
});
