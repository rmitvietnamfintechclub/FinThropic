import { describe, expect, it } from "vitest";
import { FALLBACK_REPLY, FALLBACK_REPLY_VI } from "../constants/chat.constants";
import {
  detectAnswerLanguage,
  fallbackReplyFor,
  isFallbackReplyText,
  questionLanguage,
} from "./language";

describe("questionLanguage (PBI-054 TC5)", () => {
  it.each([
    "ê mình mới vô thì được chọn team nào vậy?",
    "Thủ đô của nước Úc là thành phố nào?",
    "Phí hội viên là bao nhiêu?",
    "Có gì mới không?",
    "Phí hội viên là gì?".normalize("NFD"),
  ])("detects Vietnamese with tone marks: %s", (question) => {
    expect(questionLanguage(question)).toBe("vi");
  });

  it.each([
    "Kinh phi hoi vien duoc mien cho thanh vien moi khi nao?",
    "yo, co j lien quan den fiannce k br",
    "clb hop o dau z, thu may, may h",
    "moi vo thi phai dong tien k hay free",
    "e mua do 350k r thi tu tra xong xin lai dc k ae",
    "hoa don giu sao, de lau qua co bi j k",
    "bao h thi dc tra tien lai v",
    "sk cua e ngay 20/3, gui proposal tre nhat la hom nao, can ghi nhung j",
    "team reseach nam nay vt ve cai gi z",
    "share doc cua clb cho dua ban ngoai dc hong",
    "phi tham du bn tien v ad",
    "khong co",
    "phi clb",
    "bao nhieu",
  ])("detects Vietnamese without tone marks, teencode, or mixed phrasing: %s", (question) => {
    expect(questionLanguage(question)).toBe("vi");
  });

  it.each([
    "Do I need approval for a purchase above 200,000 VND?",
    "What is the club membership fee per semester?",
    "Who won the 2018 World Cup final?",
    "What is the café menu for the club event?",
    "Where should I upload my résumé?",
    "Can I share a doc with a non-member?",
    "What is the GUI for the portal?",
    "How do I join CLB FinTech?",
    "What is the CLB fee?",
    "What does KPI-7 track each semester?",
    "",
    "   ",
    "12345 ???",
  ])("detects English or defaults to English: %s", (question) => {
    expect(questionLanguage(question)).toBe("en");
  });
});

describe("fallback helpers", () => {
  it("picks the fallback sentence matching the language", () => {
    expect(fallbackReplyFor("en")).toBe(FALLBACK_REPLY);
    expect(fallbackReplyFor("vi")).toBe(FALLBACK_REPLY_VI);
  });

  it("recognizes both exact fallback sentences and rejects other text", () => {
    expect(isFallbackReplyText(FALLBACK_REPLY)).toBe(true);
    expect(isFallbackReplyText(FALLBACK_REPLY_VI)).toBe(true);
    expect(isFallbackReplyText("Not found.")).toBe(false);
  });
});

describe("detectAnswerLanguage", () => {
  it("identifies both fallback sentences directly", () => {
    expect(detectAnswerLanguage(FALLBACK_REPLY)).toBe("en");
    expect(detectAnswerLanguage(FALLBACK_REPLY_VI)).toBe("vi");
  });

  it("ignores quoted Vietnamese document names inside an English answer", () => {
    const answer = "According to Báo cáo tài chính.pdf [1], the membership fee is 50,000 VND [1].";
    expect(detectAnswerLanguage(answer, ["Báo cáo tài chính.pdf"])).toBe("en");
  });

  it("ignores quoted English document names inside a Vietnamese answer", () => {
    const answer = "Theo five-page-text.pdf [1], phí hội viên là 50,000 VND mỗi học kỳ [1].";
    expect(detectAnswerLanguage(answer, ["five-page-text.pdf"])).toBe("vi");
  });
});
