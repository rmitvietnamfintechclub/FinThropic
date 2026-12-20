import "server-only";
import type { ChatAnswerDto, ChatCitationDto } from "@/contracts/chat.dto";
import type { CitationSourceDto } from "@/contracts/citations.dto";

// TEMPORARY MOCK CONTENT for clicking through the chat screens. Every document, name, number and
// passage here is made up: the repository is public, so nothing comes from a real club document.

interface Source {
  citation: Omit<ChatCitationDto, "number">;
  source: CitationSourceDto;
}

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

/** Made-up text around a passage, so the source panel can show it highlighted in place (#408). */
function around(before: string, passage: string, after: string) {
  const text = `${before}${passage}${after}`;
  return { text, passageStart: before.length, passageEnd: before.length + passage.length };
}

function source(
  n: number,
  documentName: string,
  place: Extract<CitationSourceDto, { available: true }>["place"],
  label: string | null,
  passage: string,
  context?: ReturnType<typeof around>,
): Source {
  return {
    citation: {
      chunkId: id(n),
      documentName,
      ...(place.type === "pdf" ? { page: place.page } : { label: label ?? "" }),
    },
    source: { available: true, documentName, place, passage, ...(context ? { context } : {}) },
  };
}

const HANDBOOK = source(
  1,
  "Sample Club Handbook.pdf",
  { type: "pdf", page: 12 },
  null,
  "The technology team looks after the club's digital tools and helps other teams with technical projects. This is made-up sample text.",
  around(
    "Chapter 3. Teams. Each team has a lead chosen at the start of the semester. ",
    "The technology team looks after the club's digital tools and helps other teams with technical projects. This is made-up sample text.",
    " New members join a team after their first month. This is made-up sample text.",
  ),
);
const CHARTER = source(
  2,
  "Sample Club Charter.docx",
  { type: "docx", section: "4.2 Technology team" },
  "section 4.2 Technology team",
  "4.2 Technology team. The team gives technical support at club events and reports to the executive board each month. This is made-up sample text.",
  around(
    "",
    "4.2 Technology team. The team gives technical support at club events and reports to the executive board each month. This is made-up sample text.",
    "\nThe team keeps a list of the club's accounts and passes it on at each handover. This is made-up sample text.",
  ),
);
const BUDGET = source(
  3,
  "Sample Event Budget.xlsx",
  { type: "xlsx", sheet: "Events", row: 18 },
  "sheet Events, row 18",
  "Item: Software subscriptions | Team: Technology | Amount (VND): 1,200,000 | Note: made-up sample row",
);
const EQUIPMENT = source(
  4,
  "Sample Equipment List.csv",
  { type: "csv", row: 7 },
  "row 7",
  "Item: Projector | Quantity: 2 | Kept by: Events team | Note: made-up sample row",
);
/** Cited, but the reader may no longer open it. */
const WITHDRAWN: Source = {
  citation: { chunkId: id(5), documentName: "Sample Planning Notes.docx", label: "section 1 Plan" },
  source: { available: false },
};

const SOURCES = [HANDBOOK, CHARTER, BUDGET, EQUIPMENT, WITHDRAWN];

export const findSource = (chunkId: string): CitationSourceDto =>
  SOURCES.find((entry) => entry.citation.chunkId === chunkId)?.source ?? { available: false };

type Content = Pick<ChatAnswerDto, "text" | "citations" | "outcome">;

const cite = (...entries: Source[]) =>
  entries.map((entry, index) => ({ number: index + 1, ...entry.citation }));

export function citedAnswer(vietnamese: boolean): Content {
  return {
    text: vietnamese
      ? "Ban công nghệ **quản lý các công cụ số** của câu lạc bộ [1] và hỗ trợ kỹ thuật tại các sự kiện [2]."
      : "The technology team **looks after the club's digital tools** [1] and gives technical support at club events [2].",
    citations: cite(HANDBOOK, CHARTER),
    outcome: "answered",
  };
}

export function tableAnswer(vietnamese: boolean): Content {
  const rows = vietnamese
    ? [
        "| Hạng mục | Ban phụ trách | Số lượng | Số tiền (VND) | Nguồn kinh phí | Ghi chú |",
        "| --- | --- | --- | --- | --- | --- |",
        "| Phần mềm [1] | Công nghệ | 3 | 1.200.000 | Quỹ câu lạc bộ | Gia hạn hằng năm |",
        "| Máy chiếu [2] | Sự kiện | 2 | 0 | Đã có sẵn | Mượn theo phiếu |",
      ]
    : [
        "| Item | Team in charge | Quantity | Amount (VND) | Paid from | Note |",
        "| --- | --- | --- | --- | --- | --- |",
        "| Software subscriptions [1] | Technology | 3 | 1,200,000 | Club fund | Renewed every year |",
        "| Projector [2] | Events | 2 | 0 | Already owned | Borrowed with a form |",
      ];
  return {
    text: [vietnamese ? "Các mục liên quan:" : "These are the matching items:", "", ...rows].join(
      "\n",
    ),
    citations: cite(BUDGET, EQUIPMENT),
    outcome: "answered",
  };
}

export function refusedAnswer(): Content {
  return {
    text: "The planning notes describe the next steps [1]. Open the source to see what happens when access is refused.",
    citations: cite(WITHDRAWN),
    outcome: "answered",
  };
}

export function notAvailableAnswer(vietnamese: boolean): Content {
  return {
    text: vietnamese
      ? "Tôi không tìm thấy đủ thông tin trong tài liệu của câu lạc bộ để trả lời câu hỏi này."
      : "I couldn't find enough information in the club documents to answer that question.",
    citations: [],
    outcome: "not_available",
  };
}

export function streamedAnswer(vietnamese: boolean): Content {
  const base = citedAnswer(vietnamese);
  return {
    ...base,
    text: vietnamese
      ? `${base.text}\n\n- Quản lý tài khoản và công cụ dùng chung [1]\n- Chuẩn bị thiết bị trước mỗi sự kiện [2]\n- Báo cáo cho ban điều hành mỗi tháng [2]`
      : `${base.text}\n\n- Manages shared accounts and tools [1]\n- Prepares equipment before each event [2]\n- Reports to the executive board every month [2]`,
  };
}

/** One saved conversation of the history list, made to show one way an answer can render. */
export interface RenderSample {
  question: string;
  content: Content;
}

const answered = (text: string, ...sources: Source[]): Content => ({
  text,
  citations: cite(...sources),
  outcome: "answered",
});

/**
 * The made-up history every mock account starts with: one conversation per kind of answer, so
 * the renderer can be checked by opening each one. Newest first.
 */
export function renderSamples(): RenderSample[] {
  return [
    {
      question: "Render: headings and text styles",
      content: answered(
        [
          "# Heading level 1",
          "Plain paragraph with **bold**, *italic*, ***bold italic***, ~~strikethrough~~ and `inline code` [1].",
          "",
          "## Heading level 2",
          "A second paragraph that is long enough to wrap onto several lines on a phone, so the line height and the reading width can be checked at 360 px as well as on a wide screen [2].",
          "",
          "### Heading level 3",
          "#### Heading level 4",
          "##### Heading level 5",
          "###### Heading level 6",
          "Line one of a paragraph  ",
          "line two after a hard break.",
        ].join("\n"),
        HANDBOOK,
        CHARTER,
      ),
    },
    {
      question: "Render: bullet, numbered and nested lists",
      content: answered(
        [
          "Bullet list:",
          "",
          "- Manages shared accounts [1]",
          "- Prepares equipment before each event",
          "  - Projector and cables",
          "  - Microphones",
          "    - Spare batteries",
          "- Reports to the board every month [2]",
          "",
          "Numbered list:",
          "",
          "1. Send the request form",
          "2. Wait for approval from the team lead",
          "3. Collect the equipment",
          "",
          "A list that starts at 4:",
          "",
          "4. Return the equipment",
          "5. Sign the return sheet",
          "",
          "Task list:",
          "",
          "- [x] Book the room",
          "- [ ] Print the agenda",
        ].join("\n"),
        HANDBOOK,
        CHARTER,
      ),
    },
    {
      question: "Render: wide table with citations",
      content: answered(
        [
          "Event budget by item, all numbers made up:",
          "",
          "| Item | Team | Quantity | Unit price (VND) | Total (VND) | Paid from | Approved by | Due date | Status | Note |",
          "| --- | --- | ---: | ---: | ---: | --- | --- | --- | :---: | --- |",
          "| Software subscriptions [1] | Technology | 3 | 400,000 | 1,200,000 | Club fund | Treasurer | 15 Jan | Paid | Renewed every year |",
          "| Projector [2] | Events | 2 | 0 | 0 | Already owned | Events lead | 20 Jan | Ready | Borrowed with a form |",
          "| Printed agendas | Marketing | 120 | 2,500 | 300,000 | Sponsorship | Marketing lead | 22 Jan | Pending | A very long note that should wrap or scroll inside the table box, never the page |",
          '| Snacks, "light" | Events | 1 | 850,000 | 850,000 | Club fund | Treasurer | 25 Jan | Pending | Contains a comma, and quotes |',
        ].join("\n"),
        BUDGET,
        EQUIPMENT,
      ),
    },
    {
      question: "Render: code blocks",
      content: answered(
        [
          "Inline: run `bun run dev` from `web/` [1].",
          "",
          "TypeScript:",
          "",
          "```ts",
          "export function total(items: { amount: number }[]): number {",
          "  return items.reduce((sum, item) => sum + item.amount, 0);",
          "}",
          "```",
          "",
          "SQL with a very long line that must scroll inside the block:",
          "",
          "```sql",
          "select item, team, amount from budget_rows where team = 'Technology' and amount > 1000000 order by amount desc limit 20;",
          "```",
          "",
          "Without a language:",
          "",
          "```",
          "<script>alert('shown as text, never run')</script>",
          "```",
        ].join("\n"),
        HANDBOOK,
      ),
    },
    {
      question: "Render: quote and divider",
      content: answered(
        [
          "The charter says:",
          "",
          "> The technology team gives technical support at club events and reports to the executive board each month [1].",
          ">",
          "> A second paragraph inside the same quote.",
          "",
          "---",
          "",
          "Text after the divider.",
        ].join("\n"),
        CHARTER,
      ),
    },
    {
      question: "Render: links, safe and unsafe",
      content: answered(
        [
          "- A normal link: [club website](https://example.com/club) [1]",
          "- A bare address: https://example.com/handbook",
          "- An email: <member@example.com>",
          "- An unsafe link that must not be clickable: [click me](javascript:alert(1))",
        ].join("\n"),
        HANDBOOK,
      ),
    },
    {
      question: "Render: images are never loaded",
      content: answered(
        [
          "The answer below contains a remote image. It must show its description and address as text, and nothing may be fetched:",
          "",
          "![Club logo on a stage](https://example.com/images/logo.png)",
          "",
          "An image inside a sentence: ![tiny icon](https://example.com/icon.svg) followed by text [1].",
        ].join("\n"),
        HANDBOOK,
      ),
    },
    {
      question: "Render: raw HTML is not run",
      content: answered(
        [
          "Everything below must appear as plain text or be dropped, never run:",
          "",
          "<script>alert('xss')</script>",
          "",
          '<img src=x onerror="alert(1)">',
          "",
          '<b>bold written as HTML</b> and <a href="https://example.com">an HTML link</a> [1].',
        ].join("\n"),
        HANDBOOK,
      ),
    },
    {
      question: "Render: many citations and a withdrawn source",
      content: answered(
        "The team looks after the tools [1], supports events [2], plans its budget [3] and keeps the equipment list [4][5]. Source 5 can no longer be opened.",
        HANDBOOK,
        CHARTER,
        BUDGET,
        EQUIPMENT,
        WITHDRAWN,
      ),
    },
    {
      question: "Render: not in the documents",
      content: notAvailableAnswer(false),
    },
    {
      question: "Render: Vietnamese with a table",
      content: tableAnswer(true),
    },
    {
      question: "Render: long answer with everything",
      content: answered(
        [
          "## Summary",
          "The technology team has **three** main duties [1]:",
          "",
          "1. Tools and accounts",
          "2. Event support [2]",
          "3. Monthly reports",
          "",
          "## Budget",
          "",
          "| Item | Amount (VND) |",
          "| --- | ---: |",
          "| Software [3] | 1,200,000 |",
          "| Projector [4] | 0 |",
          "",
          "## Steps",
          "",
          "```",
          "1. Fill in the form",
          "2. Send it to the team lead",
          "```",
          "",
          "> Remember to return the equipment within three days [4].",
          "",
          ...Array.from(
            { length: 6 },
            (_, i) =>
              `Paragraph ${i + 1}. Filler text so the conversation is long enough to scroll, to check that the question box stays at the bottom and the reader can scroll back up [${(i % 4) + 1}].\n`,
          ),
        ].join("\n"),
        HANDBOOK,
        CHARTER,
        BUDGET,
        EQUIPMENT,
      ),
    },
  ];
}
