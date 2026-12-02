import { afterEach, describe, expect, it, vi } from "vitest";
import { ContractError } from "@/utils/http";
import { getCitationSource } from "./citationViewer.service";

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

const SOURCE = {
  available: true,
  documentName: "Sample.pdf",
  place: { type: "pdf", page: 3 },
  passage: "Sample passage",
};
const CASES = [
  [
    "getCitationSource",
    () => getCitationSource("abc"),
    SOURCE,
    { place: { type: "pdf", page: "3" } },
  ],
] as const;

describe("citation service", () => {
  it.each(CASES)(
    "%s drops an unknown field and rejects a wrong type",
    async (_name, call, good, bad) => {
      reply({ ...good, secret: "never kept" });
      await expect(call()).resolves.not.toHaveProperty("secret");
      reply({ ...good, ...bad });
      await expect(call()).rejects.toBeInstanceOf(ContractError);
    },
  );

  it("keeps nothing about a refused source", async () => {
    reply({ ...SOURCE, available: false });
    await expect(getCitationSource("abc")).resolves.toEqual({ available: false });
  });
});
