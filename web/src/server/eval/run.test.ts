import { describe, expect, it } from "vitest";
import { assertGatewayEvalConfig } from "./run";

describe("eval CLI config checks", () => {
  it("refuses --mode gateway when AI_CHAT_FALLBACK_MODEL is set", () => {
    expect(() =>
      assertGatewayEvalConfig({ AI_CHAT_FALLBACK_MODEL: "google:gemini-3.5-flash-lite" }),
    ).toThrow("AI_CHAT_FALLBACK_MODEL");
  });

  it("allows --mode gateway when AI_CHAT_FALLBACK_MODEL is unset or blank", () => {
    expect(() => assertGatewayEvalConfig({})).not.toThrow();
    expect(() => assertGatewayEvalConfig({ AI_CHAT_FALLBACK_MODEL: "   " })).not.toThrow();
  });
});
