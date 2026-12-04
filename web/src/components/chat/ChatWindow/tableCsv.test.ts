import { describe, expect, it } from "vitest";
import { csvField, tableRows, toCsv } from "./tableCsv";

describe("csvField", () => {
  it("leaves plain text as it is", () => {
    expect(csvField("Member")).toBe("Member");
    expect(csvField("")).toBe("");
  });

  it("quotes a comma, a line break and a carriage return", () => {
    expect(csvField("100,000 VND")).toBe('"100,000 VND"');
    expect(csvField("first\nsecond")).toBe('"first\nsecond"');
    expect(csvField("first\r\nsecond")).toBe('"first\r\nsecond"');
  });

  it("puts a ' before a cell that a spreadsheet could run as a formula", () => {
    expect(csvField("=SUM(A1:A9)")).toBe("'=SUM(A1:A9)");
    expect(csvField("@import")).toBe("'@import");
    expect(csvField("-1+2")).toBe("'-1+2");
    expect(csvField("+cmd")).toBe("'+cmd");
    // Quoted as well when it needs it.
    expect(csvField('=HYPERLINK("x","y")')).toBe('"\'=HYPERLINK(""x"",""y"")"');
  });

  it("leaves a plain number alone, even a negative one", () => {
    expect(csvField("-1200")).toBe("-1200");
    expect(csvField("+5")).toBe("+5");
    expect(csvField("12.5%")).toBe("12.5%");
    expect(csvField("-1,200,000")).toBe('"-1,200,000"');
  });

  it("doubles quotes inside a quoted field", () => {
    expect(csvField('the "Lead" role')).toBe('"the ""Lead"" role"');
  });
});

describe("toCsv", () => {
  it("joins fields with commas and rows with CRLF, header first", () => {
    expect(
      toCsv([
        ["Role", "Fee"],
        ["Member", "100,000"],
        ["Guest", "200"],
      ]),
    ).toBe('Role,Fee\r\nMember,"100,000"\r\nGuest,200');
  });

  it("keeps Vietnamese text unchanged", () => {
    expect(
      toCsv([
        ["Vai trò", "Phí"],
        ["Thành viên", "100.000 đồng"],
      ]),
    ).toBe("Vai trò,Phí\r\nThành viên,100.000 đồng");
  });
});

describe("tableRows", () => {
  it("reads every cell as shown, header row included", () => {
    const table = document.createElement("table");
    table.innerHTML = [
      "<thead><tr><th>Role</th><th>Fee</th></tr></thead>",
      "<tbody><tr><td>Member <button>[1]</button></td><td>  100\n  VND </td></tr></tbody>",
    ].join("");
    expect(tableRows(table)).toEqual([
      ["Role", "Fee"],
      ["Member [1]", "100 VND"],
    ]);
  });
});
