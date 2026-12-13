import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Welcome } from ".";
import { formatClock } from "@/common/ui/brand/useClock";

afterEach(cleanup);

describe("Welcome", () => {
  it("introduces FinThropic with one main heading", () => {
    render(<Welcome />);
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0].textContent?.trim()).toBe(
      "Ask FinThropic Get answers From justified sources",
    );
    expect(screen.getByRole("main")).toBeInTheDocument();
  });

  it("has no in-page links, so the address stays /", () => {
    const { container } = render(<Welcome />);
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(["/sign-in"]);
    expect(container.querySelector("[id='about'], [id='main']")).toBeNull();
  });

  it("drops a leftover # part from the address", () => {
    window.history.replaceState(null, "", "/#about");
    render(<Welcome />);
    expect(window.location.hash).toBe("");
    expect(window.location.pathname).toBe("/");
  });

  it("has no header tabs: About is the only section after the hero", () => {
    const { container } = render(<Welcome />);
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(container.querySelectorAll("main > section")).toHaveLength(2);
  });

  it("has one Sign in link, in the hero, and none in the header", () => {
    render(<Welcome />);
    const signIn = screen.getAllByRole("link", { name: "Sign in" });
    expect(signIn).toHaveLength(1);
    expect(signIn[0]).toHaveAttribute("href", "/sign-in");
    expect(screen.getByRole("main")).toContainElement(signIn[0]);
    expect(screen.getByRole("banner").querySelector("a")).toBeNull();
  });

  it("names the club in the header only, without the old introduction", () => {
    const { container } = render(<Welcome />);
    const banner = screen.getByRole("banner");
    expect(banner).toHaveTextContent("RMIT Vietnam FinTech Club");
    expect(banner).not.toHaveTextContent("FinThropic");
    expect(screen.getByRole("main")).not.toHaveTextContent("RMIT Vietnam FinTech Club");
    expect(container.textContent).not.toMatch(/is the club's assistant/);
  });

  it("shows no club content: no citation marker and no file name (PBI-043 AC1)", () => {
    const { container } = render(<Welcome />);
    expect(container.textContent).not.toMatch(/\[\d+\]|\.(pdf|docx|xlsx|csv)\b/i);
  });

  it("has no card or buttons beside the logo", () => {
    render(<Welcome />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByRole("img", { name: "FinThropic logo" })).toBeInTheDocument();
  });

  it("ends with About: no footer and no list of file types", () => {
    const { container } = render(<Welcome />);
    expect(screen.queryByRole("contentinfo")).toBeNull();
    expect(container.textContent).not.toMatch(/File types|Have a question|Scroll to explore/);
    expect(container.querySelector("main > section:last-child")).toHaveTextContent(
      "There is no public sign-up.",
    );
  });
});

describe("formatClock", () => {
  it("writes midnight as 12 and pads the minutes", () => {
    expect(formatClock(new Date(2026, 11, 1, 0, 5))).toBe("12:05am, 1 December 2026");
  });

  it("uses pm from noon", () => {
    expect(formatClock(new Date(2026, 11, 1, 13, 41))).toBe("1:41pm, 1 December 2026");
  });
});
