import { describe, expect, it } from "vitest";
import { ACCOUNT_NAME_MAX_LENGTH, createUserRequestDtoSchema, userDtoSchema } from "./accounts.dto";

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
