import "server-only";
import { getEnv } from "@/server/config/env";
import { z } from "zod";
import { CHAT_QUESTION_MAX_LENGTH } from "@/contracts/chat.dto";

// A club-operated OPUS-MT inference endpoint can supply the same translation arm
// as the offline replay. No remote translation by default. Never send history.
const response = z
  .array(z.object({ translation_text: z.string().trim().min(1).max(CHAT_QUESTION_MAX_LENGTH) }))
  .nonempty();
const TRANSLATION_TIMEOUT_MS = 1200;

// Local keyword translations for a small serverless deployment or an unavailable translator.
const vocabulary: Record<string, string> = {
  "ngan sach": "budget",
  "kinh phi": "funding",
  "chi phi": "cost expenses",
  "thanh toan": "payment",
  "hoan tien": "refund reimbursement",
  "hoa don": "invoice receipt",
  "tai tro": "sponsorship",
  "su kien": "event",
  "dien gia": "speaker",
  "doi tac": "partner",
  "dia diem": "venue",
  "dang ky": "registration",
  "thanh vien": "member",
  "tuyen dung": "recruitment",
  "truyen thong": "marketing communications",
  "quy dinh": "rules policy",
  "thu tuc": "procedure",
  "phe duyet": "approval",
  "thoi han": "deadline",
  "bao cao": "report",
  "ke hoach": "plan",
  "cau lac bo": "club",
  clb: "club",
  "sinh vien": "student",
  "hoc ky": "semester",
  "cuoc thi": "competition",
  "giai thuong": "prize",
  "bai viet": "post",
};

export function englishTerms(question: string) {
  const folded =
    " " +
    question
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replaceAll("đ", "d")
      .replace(/[^a-z0-9]+/g, " ") +
    " ";
  const terms = Object.entries(vocabulary)
    .filter(([term]) => folded.includes(" " + term + " "))
    .map(([, en]) => en);
  return [...terms, question].join(" ").slice(0, CHAT_QUESTION_MAX_LENGTH);
}

export async function translateQuestion(question: string): Promise<string> {
  const { OPUS_MT_URL: url, OPUS_MT_TOKEN: token } = getEnv();
  if (url && token) {
    try {
      const result = await fetch(url, {
        method: "POST",
        redirect: "error",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ inputs: question }),
        signal: AbortSignal.timeout(TRANSLATION_TIMEOUT_MS),
      });
      if (result.ok) return response.parse(await result.json())[0].translation_text;
    } catch {
      // Fall through. Error details may include the URL or the question.
    }
  }
  return englishTerms(question);
}
