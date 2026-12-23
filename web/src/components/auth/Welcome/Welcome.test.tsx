import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Welcome } from ".";
import { formatClock } from "@/common/ui/brand/useClock";

afterEach(cleanup);

describe("Welcome", () => {
  it("introduces FinThropic with one main heading", () => {
    render(<Welcome />);
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0].textContent?.trim()).toBe("FinThropic");
    expect(screen.getByRole("main")).toBeInTheDocument();
  });

  it("has no in-page links, so the address stays /", () => {
    const { container } = render(<Welcome />);
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(["/sign-in", "/sign-in"]);
    expect(container.querySelector("[id='about'], [id='main']")).toBeNull();
  });

  it("drops a leftover # part from the address", () => {
    window.history.replaceState(null, "", "/#about");
    render(<Welcome />);
    expect(window.location.hash).toBe("");
    expect(window.location.pathname).toBe("/");
  });

  it("has one screen for each particle picture, then About", () => {
    const { container } = render(<Welcome />);
    expect(screen.queryByRole("navigation")).toBeNull();
    // Five pictures in hooks/particleShapes.ts: the logo and four chapters.
    expect(container.querySelectorAll("[data-stage] section")).toHaveLength(5);
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(5);
  });

  it("offers Sign in on the first screen and at the end, not in the header", () => {
    render(<Welcome />);
    expect(screen.getAllByRole("link", { name: "Sign in" })).toHaveLength(2);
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

  it("keeps the logo image and hides the canvas from screen readers", () => {
    const { container } = render(<Welcome />);
    expect(screen.getByRole("img", { name: "FinThropic logo" })).toBeInTheDocument();
    expect(container.querySelector("canvas")).toHaveAttribute("aria-hidden");
  });

  it("can pause the background motion", () => {
    render(<Welcome />);
    fireEvent.click(screen.getByLabelText("Pause the background motion"));
    expect(screen.getByLabelText("Play the background motion")).toBeInTheDocument();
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
