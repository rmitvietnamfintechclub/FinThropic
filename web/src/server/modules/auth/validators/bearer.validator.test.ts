import { describe, expect, it } from "vitest";
import { readBearerToken } from "./bearer.validator";

function withHeader(value?: string) {
  return new Request("http://localhost/x", value ? { headers: { authorization: value } } : {});
}

describe("readBearerToken", () => {
  it("reads the token after Bearer", () =>
    expect(readBearerToken(withHeader("Bearer abc.def"))).toBe("abc.def"));
  it("accepts any case for the scheme", () =>
    expect(readBearerToken(withHeader("bearer abc"))).toBe("abc"));
  it("is null without the header", () => expect(readBearerToken(withHeader())).toBeNull());
  it("is null for another scheme", () =>
    expect(readBearerToken(withHeader("Basic abc"))).toBeNull());
  it("is null for Bearer with no token", () =>
    expect(readBearerToken(withHeader("Bearer "))).toBeNull());
  it("is null for a token with spaces", () =>
    expect(readBearerToken(withHeader("Bearer a b"))).toBeNull());
});
