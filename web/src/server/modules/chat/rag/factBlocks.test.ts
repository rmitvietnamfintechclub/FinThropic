import { describe, expect, it } from "vitest";
import { isFactClaim, markUncitedFactBlocks } from "./factBlocks";

describe("isFactClaim (PBI-010.3 #89)", () => {
  it.each([
    "The steps are:",
    "Here are the guidelines:",
    "Các bước thực hiện như sau:",
    "Step 1:",
    "Bước 2:",
    "Step 1: Open the registration portal.",
    "Bước 1: Mở biểu mẫu đăng ký.",
    "Note: Follow the steps below.",
    "• Follow the steps below.",
    "[ ] Open the portal online.",
    '"Follow these steps." Then wait for review.',
    "(See below.) Please apply online.",
    "Please read the instructions below  \nFollow the steps carefully.",
    "Đây là bước thứ hai.",
    "You may submit a form online.",
    "Please contact the club if you need help.",
  ])("leaves non-fact guidance and lead-in text unmarked: %s", (text) => {
    expect(isFactClaim(text)).toBe(false);
    expect(markUncitedFactBlocks(text, 2)).toEqual([{ kind: "paragraph", text, noSource: false }]);
  });

  it.each([
    ["number", "The membership fee is 200,000."],
    ["English weekday and schedule", "Members meet every Friday."],
    ["contextual month", "Applications close in May."],
    ["Vietnamese date and schedule", "Họp định kỳ vào thứ Sáu hàng tuần."],
    ["Vietnamese contextual lowercase weekday", "Buổi họp diễn ra vào thứ hai."],
    ["English written quantity", "Requests require two weeks of notice."],
    [
      "English compound written quantity",
      "Requires fourteen days of notice and sixty percent approval.",
    ],
    ["Vietnamese written quantity", "Cần tối thiểu hai tuần thông báo trước."],
    ["Vietnamese compound written quantity", "Cần hai mươi ngày thông báo trước."],
    ["single-word proper noun mid-sentence", "Submit forms to the Treasurer."],
    ["possessive proper noun", "Follow the Treasurer's instructions."],
    ["hyphenated proper noun", "Submit to the Co-Treasurer."],
    ["PascalCase brand name", "Submit forms to FinThropic."],
    ["PascalCase brand name at sentence start", "FinThropic stores club handbooks."],
    ["acronym entity", "EBMB approves executive budgets."],
    ["Vietnamese multi-word proper noun", "Nguyễn Văn An phụ trách duyệt chi."],
    ["inline step label with factual date", "Step 1: Submit requests by 15 March."],
  ])("marks uncited factual claims with %s signal", (_signal, text) => {
    expect(isFactClaim(text)).toBe(true);
    expect(markUncitedFactBlocks(text, 2)).toEqual([{ kind: "paragraph", text, noSource: true }]);
  });
});

describe("markUncitedFactBlocks (PBI-010.3 #89)", () => {
  it("handles ordered lists, nested lists, code blocks, inline code, and links accurately", () => {
    const ordered = "1. Submit the form online.\n2. Submit before 15 March 2026.";
    expect(markUncitedFactBlocks(ordered, 2)).toEqual([
      { kind: "list_item", text: "Submit the form online.", noSource: false },
      { kind: "list_item", text: "Submit before 15 March 2026.", noSource: true },
    ]);

    const nested = [
      "- Funding deadlines:",
      "  - Submit requests by 15 March 2026.",
      "  - Review happens online [1].",
    ].join("\n");
    expect(markUncitedFactBlocks(nested, 2)).toEqual([
      { kind: "list_item", text: "Funding deadlines:", noSource: false },
      { kind: "list_item", text: "Submit requests by 15 March 2026.", noSource: true },
      { kind: "list_item", text: "Review happens online [1].", noSource: false },
    ]);

    const codeAnswer = [
      "Use `arr[1]` for 2026.",
      "",
      "```python",
      "x = 2026",
      "```",
      "",
      "    limit = 500",
    ].join("\n");
    expect(markUncitedFactBlocks(codeAnswer, 2)).toEqual([
      { kind: "paragraph", text: "Use `arr[1]` for 2026.", noSource: true },
      { kind: "code", text: "```python\nx = 2026\n```", noSource: false },
      { kind: "code", text: "limit = 500", noSource: false },
    ]);

    const urlLink = "Read [the guide](https://example.com/2026/rules) before applying.";
    expect(markUncitedFactBlocks(urlLink, 2)).toEqual([
      { kind: "paragraph", text: urlLink, noSource: false },
    ]);

    const numericLinkLabel = "Read [2026 guide](https://example.com) before applying.";
    expect(markUncitedFactBlocks(numericLinkLabel, 2)).toEqual([
      { kind: "paragraph", text: numericLinkLabel, noSource: true },
    ]);

    const autolink = "See <https://example.com/2026/rules> for general guidance.";
    expect(markUncitedFactBlocks(autolink, 2)).toEqual([
      { kind: "paragraph", text: autolink, noSource: false },
    ]);

    const multilineAndQuote = [
      "- General guidance\n  Check the website.",
      "",
      "> The fee is 200,000 VND.",
    ].join("\n");
    expect(markUncitedFactBlocks(multilineAndQuote, 2)).toEqual([
      { kind: "list_item", text: "General guidance\n  Check the website.", noSource: false },
      { kind: "paragraph", text: "The fee is 200,000 VND.", noSource: true },
    ]);
  });

  it("parses GFM tables per row so one citation only clears its own row", () => {
    const table = [
      "| Item | Fee (2026) | Deadline |",
      "| --- | --- | --- |",
      "| Membership | 200,000 VND | 15 March [1] |",
      "| Event | 50,000 VND | 20 April |",
      "| Status | General guidance | Online only |",
      "| Formula | `arr[1]` | Submitted by May 5 |",
    ].join("\n");

    expect(markUncitedFactBlocks(table, 2)).toEqual([
      { kind: "table_header", text: "| Item | Fee (2026) | Deadline |", noSource: false },
      { kind: "table_row", text: "| Membership | 200,000 VND | 15 March [1] |", noSource: false },
      { kind: "table_row", text: "| Event | 50,000 VND | 20 April |", noSource: true },
      { kind: "table_row", text: "| Status | General guidance | Online only |", noSource: false },
      { kind: "table_row", text: "| Formula | `arr[1]` | Submitted by May 5 |", noSource: true },
    ]);
  });

  it("marks every uncited factual row independently inside mixed answers", () => {
    const mixed = [
      "## Semester Schedule",
      "",
      "Overview:",
      "",
      "| Activity | Schedule |",
      "| --- | --- |",
      "| Board meeting | Every Friday |",
      "| Budget deadline | 30 November |",
      "",
      "- Submit forms online.",
      "- Attendance requires eighty percent participation [2].",
      "",
      "```txt",
      "internal code 2026",
      "```",
    ].join("\n");

    expect(markUncitedFactBlocks(mixed, 2)).toEqual([
      { kind: "heading", text: "## Semester Schedule", noSource: false },
      { kind: "paragraph", text: "Overview:", noSource: false },
      { kind: "table_header", text: "| Activity | Schedule |", noSource: false },
      { kind: "table_row", text: "| Board meeting | Every Friday |", noSource: true },
      { kind: "table_row", text: "| Budget deadline | 30 November |", noSource: true },
      { kind: "list_item", text: "Submit forms online.", noSource: false },
      {
        kind: "list_item",
        text: "Attendance requires eighty percent participation [2].",
        noSource: false,
      },
      { kind: "code", text: "```txt\ninternal code 2026\n```", noSource: false },
    ]);
  });
});
