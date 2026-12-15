import { describe, expect, it } from "vitest";
import { conversationListDtoSchema } from "./conversations.dto";

// Supabase sends timestamptz as "+00:00", not "Z": the list must still parse, or the sidebar shows
// "We could not load your conversations" while the chats are saved.
describe("conversationListDtoSchema", () => {
  it("accepts the timestamp Supabase sends", () => {
    const list = {
      items: [
        {
          id: "0b7c1a52-9a3e-4f43-8d0e-6f1d2c3b4a51",
          title: "Who leads the club?",
          updatedAt: "2026-12-15T08:10:15.686291+00:00",
        },
      ],
      page: 1,
      pageSize: 100,
      total: 1,
    };
    expect(conversationListDtoSchema.safeParse(list).success).toBe(true);
  });
});
