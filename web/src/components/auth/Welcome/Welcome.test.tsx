import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Welcome } from ".";
import { formatClock } from "@/common/ui/brand/useClock";

afterEach(cleanup);

describe("Welcome", () => {
  it("introduces FinThropic with one main heading", () => {
    render(<Welcome />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    // The letters that fly are hidden from screen readers, which get the whole sentence.
    expect(screen.getByRole("heading", { level: 1, name: "FinThropic" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Every club answer, with its source." }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Accounts are for club members." }),
    ).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveTextContent("RMIT Vietnam FinTech Club");
  });

  it("links only to sign-in, from the header, the first screen and the end", () => {
    render(<Welcome />);
    const links = screen.getAllByRole("link", { name: "Sign in" });
    expect(links.map((link) => link.getAttribute("href"))).toEqual(Array(3).fill("/sign-in"));
    expect(screen.getAllByRole("link")).toHaveLength(3);
  });

  it("can pause the motion", () => {
    render(<Welcome />);
    fireEvent.click(screen.getAllByLabelText("Pause the motion")[0]);
    expect(screen.getAllByLabelText("Play the motion")).toHaveLength(3);
  });

  it("moves on to how it works from the first screen", () => {
    render(<Welcome />);
    const scrollTo = vi.fn();
    const demo = screen.getByRole("heading", { name: /with its source/ }).closest("section")!;
    demo.scrollIntoView = scrollTo;
    fireEvent.click(screen.getByRole("button", { name: "See how it works" }));
    expect(scrollTo).toHaveBeenCalledOnce();
  });

  it("drops a leftover # part from the address", () => {
    window.history.replaceState(null, "", "/#about");
    render(<Welcome />);
    expect(window.location.hash).toBe("");
    expect(window.location.pathname).toBe("/");
  });

  it("describes every screen picture and says the content is made up", () => {
    const { container } = render(<Welcome />);
    const screens = [...container.querySelectorAll("img")].filter((image) =>
      decodeURIComponent(image.src).includes("/welcome/"),
    );
    expect(screens).toHaveLength(4);
    for (const image of screens) expect(image.alt).not.toBe("");
    expect(container).toHaveTextContent("made-up questions and documents");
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
