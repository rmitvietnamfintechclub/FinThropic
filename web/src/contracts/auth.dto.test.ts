import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  forgotPasswordRequestDtoSchema,
  SET_PASSWORD_LINK_TYPES,
  setPasswordRequestDtoSchema,
} from "./auth.dto";

// The shape of a Supabase token hash (56 hex characters), built so no scanner takes it for a key.
const TOKEN_HASH = "0f".repeat(28);

describe("forgotPasswordRequestDtoSchema", () => {
  it("trims the email and drops other fields", () => {
    expect(
      forgotPasswordRequestDtoSchema.parse({ email: " a@example.com ", password: "x" }),
    ).toEqual({ email: "a@example.com" });
  });

  it("refuses a missing or malformed email", () => {
    expect(forgotPasswordRequestDtoSchema.safeParse({}).success).toBe(false);
    expect(forgotPasswordRequestDtoSchema.safeParse({ email: "not-an-email" }).success).toBe(false);
  });
});

describe("setPasswordRequestDtoSchema", () => {
  const valid = { tokenHash: TOKEN_HASH, type: "recovery", password: "x".repeat(15) };

  it("accepts a reset link and an invitation link", () => {
    expect(setPasswordRequestDtoSchema.parse(valid)).toEqual(valid);
    expect(setPasswordRequestDtoSchema.parse({ ...valid, type: "invite" }).type).toBe("invite");
  });

  it("accepts the PKCE form of the token", () => {
    const tokenHash = `pkce_${TOKEN_HASH}`;
    expect(setPasswordRequestDtoSchema.parse({ ...valid, tokenHash }).tokenHash).toBe(tokenHash);
  });

  it("refuses another link type, such as a magic link or an email change", () => {
    for (const type of ["magiclink", "email_change", "signup", ""]) {
      expect(setPasswordRequestDtoSchema.safeParse({ ...valid, type }).success).toBe(false);
    }
  });

  it("refuses a token that is empty, too long or has other characters", () => {
    for (const tokenHash of ["", "a".repeat(257), "abc def", "abc&type=invite"]) {
      expect(setPasswordRequestDtoSchema.safeParse({ ...valid, tokenHash }).success).toBe(false);
    }
  });

  it("applies the one password rule: 15 to 200 characters, kept exactly as typed", () => {
    const password = (value: string) =>
      setPasswordRequestDtoSchema.safeParse({ ...valid, password: value });
    expect(password("x".repeat(14)).success).toBe(false);
    expect(password("x".repeat(201)).success).toBe(false);
    expect(password(" fifteen chars ").data?.password).toBe(" fifteen chars ");
  });
});

// The reset (#238) and invitation (#398) emails link to /set-password with the type this contract
// accepts. Supabase's default templates send their own link, which the app cannot finish.
describe("the email templates in supabase/", () => {
  const supabaseDir = path.resolve(import.meta.dirname, "../../../supabase");
  // trimEnd: the checkout may have Windows line endings.
  const configLines = readFileSync(path.join(supabaseDir, "config.toml"), "utf8")
    .split("\n")
    .map((line) => line.trimEnd());

  /** The lines of a config.toml section, from its header to the next header. */
  function section(header: string): string[] {
    const start = configLines.indexOf(header);
    if (start === -1) return [];
    const next = configLines.findIndex((line, i) => i > start && line.startsWith("["));
    return configLines.slice(start + 1, next === -1 ? undefined : next);
  }

  for (const type of SET_PASSWORD_LINK_TYPES) {
    it(`${type}: config.toml uses templates/${type}.html, which links to /set-password`, () => {
      expect(section(`[auth.email.template.${type}]`)).toContain(
        `content_path = "./supabase/templates/${type}.html"`,
      );
      const template = readFileSync(path.join(supabaseDir, `templates/${type}.html`), "utf8");
      expect(template).toContain(
        `href="{{ .SiteURL }}/set-password?token_hash={{ .TokenHash }}&amp;type=${type}"`,
      );
    });
  }
});
