// DRAFT privacy notice (#109). It must be approved by the Head of Technology before launch. The
// approver's change sets NOTICE_IS_DRAFT to false, which removes the "Draft" label; to change the
// wording, edit only this file.
//
// Every statement comes from the repository: docs/MODELS.md (the profiles, conversations, messages
// and audit_logs tables and who may read them), docs/ENDPOINTS.md (deleting a conversation, audit
// events), ADR 0001 (Vercel, Supabase, Gemini) and #108 and #109 (6 months). Points the approver
// must confirm, because the docs do not settle them:
// - 6 months: a nightly database job deletes older messages (#328, docs/MODELS.md "Retention").
//   Confirm the length; changing it means a new migration as well as this text.
// - The technical team's access: the secret key bypasses Row Level Security (ADR 0005).
// - Gemini: whether the production key's terms let Google keep or train on prompts, and where data
//   is processed (no region is written down).
// - OpenAI: named below because it writes the answers (docs/OPERATIONS.md, ADR 0044).
// - Who answers questions about the notice (written here as the Head of Technology).
// - Account details: how long they are kept after an account is deactivated. Not stated below.
// - Profile picture (#365): the wording under "What we store". It is kept until the person removes it.
// - Document requests (#390): the only way Admins see a question; "Who can see it" and "How long we
//   keep it" say so. If they are ever shown other question text, those sections must change.

export const NOTICE_IS_DRAFT = true;
export const DRAFT_LABEL = "Draft, waiting for approval. This text may still change.";

export interface NoticeSection {
  title: string;
  paragraphs: string[];
}

export const NOTICE_SECTIONS: NoticeSection[] = [
  {
    title: "What we store",
    paragraphs: [
      "Your account: your name, email, role (Member, EBMB or Admin), whether your account is active, your semester, and when you accepted this notice.",
      "Your profile picture, if you add one. Only you see it in FinThropic, and you can remove it at any time in Settings.",
      "Your conversations: the questions you ask, the answers FinThropic gives and the documents they cite, the title of each conversation, and any rating you give an answer.",
      "Numbers about each answer, to monitor the service: whether an answer was found, which pieces of the club's documents were used (by their ID, not their text) and how closely they matched, how many tokens the AI used, what it cost and how long it took.",
    ],
  },
  {
    title: "Why we store it",
    paragraphs: [
      "To answer your questions from the club's documents and show where each answer comes from, to let you reopen your earlier conversations, and to check that answers stay good and the service stays within its AI budget.",
    ],
  },
  {
    title: "Where it is processed",
    paragraphs: [
      "FinThropic runs on Vercel. Your account and conversations are stored in Supabase, the database service FinThropic uses.",
      "To answer, FinThropic sends your question, with earlier messages from the same conversation when they are needed to understand it, and the matching pieces of the club's documents to two AI services: Google's Gemini and OpenAI. Gemini helps find the right documents. OpenAI rewrites the question when needed, chooses the best pieces and writes the answer.",
    ],
  },
  {
    title: "How long we keep it",
    paragraphs: [
      "We keep your conversations and the numbers about each answer for 6 months, then delete them. A request for a document is deleted 6 months after you send it.",
      "You can delete a conversation yourself at any time from your chat history. Its messages and their numbers are deleted with it.",
    ],
  },
  {
    title: "Who can see it",
    paragraphs: [
      "You see your own conversations. Other members cannot see them.",
      "Admins see your account details and the numbers about each answer. They do not see your questions or the answers. If you request a document, Admins see your name, your question and your note.",
      "When an Admin creates or changes your account, the audit log records who did it and when. Only Admins can read the audit log.",
      "The club's technical team can reach the database to run and repair the service.",
    ],
  },
  {
    title: "Your choice",
    paragraphs: [
      "When you accept, we save the time you accepted, and you can start asking questions. Questions about this notice go to the club's Head of Technology.",
    ],
  },
];
