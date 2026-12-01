import { describe, expect, it } from "vitest";
import { pageToGoBackTo } from "./lastPage";

describe("pageToGoBackTo", () => {
  it.each([
    ["the only row of page 2 was deleted", { items: [], page: 2, pageSize: 20, total: 20 }, 1],
    ["several pages are gone", { items: [], page: 5, pageSize: 20, total: 41 }, 3],
    ["nothing is left at all", { items: [], page: 3, pageSize: 20, total: 0 }, 1],
    ["the page has rows", { items: [1], page: 2, pageSize: 20, total: 21 }, null],
    ["the first page is empty", { items: [], page: 1, pageSize: 20, total: 0 }, null],
  ])("when %s", (_label, list, expected) => {
    expect(pageToGoBackTo(list)).toBe(expected);
  });
});
