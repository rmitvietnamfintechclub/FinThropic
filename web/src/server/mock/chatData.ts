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

function source(
  n: number,
  documentName: string,
  place: Extract<CitationSourceDto, { available: true }>["place"],
  label: string | null,
  passage: string,
): Source {
  return {
    citation: {
      chunkId: id(n),
      documentName,
      ...(place.type === "pdf" ? { page: place.page } : { label: label ?? "" }),
    },
    source: { available: true, documentName, place, passage },
  };
}

const HANDBOOK = source(
  1,
  "Sample Club Handbook.pdf",
  { type: "pdf", page: 12 },
  null,
  "The technology team looks after the club's digital tools and helps other teams with technical projects. This is made-up sample text.",
);
const CHARTER = source(
  2,
  "Sample Club Charter.docx",
  { type: "docx", section: "4.2 Technology team" },
  "section 4.2 Technology team",
  "4.2 Technology team. The team gives technical support at club events and reports to the executive board each month. This is made-up sample text.",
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
