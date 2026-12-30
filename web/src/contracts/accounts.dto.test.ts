import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACCOUNT_NAME_MAX_LENGTH,
  accountDtoSchema,
  avatarRequestDtoSchema,
  changePasswordRequestDtoSchema,
  countPasswordBytes,
  countPasswordCharacters,
  createUserRequestDtoSchema,
  NEW_PASSWORD_MAX_BYTES,
  NEW_PASSWORD_MIN_LENGTH,
  newPasswordSchema,
  userDtoSchema,
} from "./accounts.dto";

const valid = {
  name: "Nguyen Van An",
  email: "s3999001@rmit.edu.vn",
  role: "member",
  semester: "2026C",
};

describe("createUserRequestDtoSchema", () => {
  it("accepts name, email, role and semester", () => {
    expect(createUserRequestDtoSchema.parse(valid)).toEqual(valid);
  });

  it("trims the name and the email, and lowercases the email", () => {
    const parsed = createUserRequestDtoSchema.parse({
      ...valid,
      name: "  An  ",
      email: "  S3999001@RMIT.edu.VN ",
    });
    expect(parsed.name).toBe("An");
    expect(parsed.email).toBe("s3999001@rmit.edu.vn");
  });

  it("rejects a name that is only spaces or too long", () => {
    expect(createUserRequestDtoSchema.safeParse({ ...valid, name: "   " }).success).toBe(false);
    const name = "a".repeat(ACCOUNT_NAME_MAX_LENGTH + 1);
    expect(createUserRequestDtoSchema.safeParse({ ...valid, name }).success).toBe(false);
  });

  it("rejects an email that is not one", () => {
    for (const email of ["", "not-an-email", "a@", "@rmit.edu.vn"]) {
      expect(createUserRequestDtoSchema.safeParse({ ...valid, email }).success).toBe(false);
    }
  });

  it("rejects an address outside rmit.edu.vn, with the error on the email field", () => {
    for (const email of [
      "an@gmail.com",
      "an@rmit.edu.vn.example.com",
      "an@staff.rmit.edu.vn",
      "an@rmit.edu",
    ]) {
      const result = createUserRequestDtoSchema.safeParse({ ...valid, email });
      expect(result.success).toBe(false);
      expect(result.error?.issues.map((issue) => issue.path)).toEqual([["email"]]);
    }
  });

  it("rejects a role the app does not know, or none", () => {
    expect(createUserRequestDtoSchema.safeParse({ ...valid, role: "superuser" }).success).toBe(
      false,
    );
    expect(createUserRequestDtoSchema.safeParse({ name: "An", email: valid.email }).success).toBe(
      false,
    );
  });

  it("trims and upper-cases the semester", () => {
    expect(createUserRequestDtoSchema.parse({ ...valid, semester: " 2026c " }).semester).toBe(
      "2026C",
    );
  });

  it("requires a semester", () => {
    const noSemester = { name: valid.name, email: valid.email, role: valid.role };
    expect(createUserRequestDtoSchema.safeParse(noSemester).success).toBe(false);
    for (const semester of [null, "", "   "]) {
      expect(createUserRequestDtoSchema.safeParse({ ...valid, semester }).success).toBe(false);
    }
  });

  it("rejects a semester in another format", () => {
    for (const semester of ["2026", "2026D", "Sem 1 2026", "26C"]) {
      expect(createUserRequestDtoSchema.safeParse({ ...valid, semester }).success).toBe(false);
    }
  });

  it("drops fields the contract does not know, so a status or id cannot be set", () => {
    const parsed = createUserRequestDtoSchema.parse({
      ...valid,
      status: "deactivated",
      id: "x",
    });
    expect(parsed).toEqual(valid);
  });
});

describe("userDtoSchema", () => {
  const user = {
    id: "0b7c1a52-9a3e-4f43-8d0e-6f1d2c3b4a51",
    name: "Nguyen Van An",
    email: "s3999001@rmit.edu.vn",
    role: "member",
    status: "active",
    semester: "2026C",
    lastSignInAt: null,
    createdAt: "2026-12-02T03:04:05.123Z",
  };

  it("accepts an account", () => {
    expect(userDtoSchema.parse(user)).toEqual(user);
  });

  it("drops an unknown field", () => {
    expect(userDtoSchema.parse({ ...user, passwordHash: "x" })).toEqual(user);
  });

  it("rejects a wrong type", () => {
    expect(userDtoSchema.safeParse({ ...user, role: "owner" }).success).toBe(false);
    expect(userDtoSchema.safeParse({ ...user, createdAt: 123 }).success).toBe(false);
  });
});

// The one password rule (#362): at least 15 characters and at most 72 bytes, nothing else. Both are
// counted the way Supabase Auth counts them, so the contract never accepts a password Auth refuses.
describe("newPasswordSchema", () => {
  it("uses the same minimum as minimum_password_length in supabase/config.toml", () => {
    const config = readFileSync(
      path.resolve(import.meta.dirname, "../../../supabase/config.toml"),
      "utf8",
    );
    const fromConfig = Number(/^minimum_password_length = (\d+)$/m.exec(config)?.[1]);
    expect(fromConfig).toBe(15);
    expect(NEW_PASSWORD_MIN_LENGTH).toBe(fromConfig);
  });

  it("refuses 14 characters and accepts 15", () => {
    expect(newPasswordSchema.safeParse("a".repeat(14)).success).toBe(false);
    expect(newPasswordSchema.safeParse("a".repeat(15)).success).toBe(true);
  });

  it("counts an emoji as one character, as Supabase Auth does", () => {
    // 8 emoji are 16 UTF-16 units but 8 characters to Auth.
    expect(newPasswordSchema.safeParse("\u{1F600}".repeat(8)).success).toBe(false);
    expect(newPasswordSchema.safeParse("\u{1F600}".repeat(15)).success).toBe(true);
  });

  it("accepts 72 bytes and refuses 73, because bcrypt reads only 72", () => {
    expect(NEW_PASSWORD_MAX_BYTES).toBe(72);
    expect(newPasswordSchema.safeParse("a".repeat(72)).success).toBe(true);
    expect(newPasswordSchema.safeParse("a".repeat(73)).success).toBe(false);
  });

  it("refuses a Vietnamese password under 72 characters but over 72 bytes", () => {
    const vietnamese = "Những người bạn đồng hành của câu lạc bộ thường xuyên học tập";
    expect(countPasswordCharacters(vietnamese)).toBe(61);
    expect(countPasswordBytes(vietnamese)).toBe(87);
    expect(newPasswordSchema.safeParse(vietnamese).success).toBe(false);
    const shorter = "Mùa thu Hà Nội, những con đường rợp bóng lá vàng";
    expect(countPasswordBytes(shorter)).toBe(63);
    expect(newPasswordSchema.safeParse(shorter).success).toBe(true);
  });

  it("refuses a long passphrase that is under 200 characters", () => {
    const passphrase = "correct horse battery staple ".repeat(3);
    expect(newPasswordSchema.safeParse(passphrase).success).toBe(false);
  });

  it("asks for no digit, capital or symbol", () => {
    expect(newPasswordSchema.safeParse("only lower words").success).toBe(true);
  });

  it("keeps the password exactly as typed: spaces are not trimmed and count", () => {
    const typed = ` ${"a".repeat(13)} `;
    expect(newPasswordSchema.parse(typed)).toBe(typed);
  });
});

describe("changePasswordRequestDtoSchema", () => {
  const currentPassword = "the-current-pass";

  it("uses the same rule for the new password", () => {
    const short = { currentPassword, newPassword: "a".repeat(14) };
    expect(changePasswordRequestDtoSchema.safeParse(short).success).toBe(false);
    const enough = { currentPassword, newPassword: "a".repeat(15) };
    expect(changePasswordRequestDtoSchema.safeParse(enough).success).toBe(true);
  });

  it("still refuses a new password equal to the current one", () => {
    const same = { currentPassword, newPassword: currentPassword };
    expect(changePasswordRequestDtoSchema.safeParse(same).success).toBe(false);
  });
});

describe("the profile picture", () => {
  it.each([
    ["an SVG", "data:image/svg+xml;base64,PHN2Zz4="],
    ["a web address", "https://example.com/me.png"],
    ["a path on this site", "/api/x"],
    ["a picture that is too large", `data:image/png;base64,${"A".repeat(200_000)}`],
  ])("is refused in a request when it is %s", (_label, image) => {
    expect(avatarRequestDtoSchema.safeParse({ image }).success).toBe(false);
  });

  it("is never read from another site", () => {
    const account = { name: "A", email: "a@example.com", role: "member" };
    const reads = (avatarUrl: string) =>
      accountDtoSchema.safeParse({ ...account, avatarUrl }).success;
    expect(reads("/api/account/avatar/me?v=1")).toBe(true);
    expect(reads("//evil.test/a")).toBe(false);
    expect(reads("https://evil.test/a")).toBe(false);
  });
});
