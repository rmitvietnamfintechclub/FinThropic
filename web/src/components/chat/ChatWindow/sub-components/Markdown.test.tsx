import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Markdown } from "./Markdown";

afterEach(cleanup);

describe("Markdown structure", () => {
  it("TC1: renders a table, a list and a heading", () => {
    const source = [
      "## Fees",
      "",
      "- Members pay **100,000 VND**",
      "- Guests pay twice",
      "",
      "| Role | Fee |",
      "| --- | ---: |",
      "| Member | 100 |",
      "| Guest | 200 |",
    ].join("\n");
    const { container } = render(<Markdown source={source} />);

    expect(screen.getByRole("heading", { name: "Fees" })).toBeTruthy();
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Members pay 100,000 VND",
      "Guests pay twice",
    ]);
    const region = screen.getByRole("region", { name: "Table in the answer" });
    expect(region.getAttribute("tabindex")).toBe("0");
    expect(region.querySelector("table")).toBeTruthy();
    expect(screen.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual([
      "Role",
      "Fee",
    ]);
    expect(screen.getAllByRole("row")).toHaveLength(3);
    expect(container.querySelector("strong")?.textContent).toBe("100,000 VND");
  });

  it("renders a fenced code block as escaped text", () => {
    const { container } = render(
      <Markdown source={"```ts\nconst a = '<b>x</b>';\n```\n\nUse `npm`."} />,
    );
    const block = container.querySelector("pre > code");
    expect(block?.textContent).toBe("const a = '<b>x</b>';\n");
    expect(container.querySelector("b")).toBeNull();
    expect([...container.querySelectorAll("code")].map((code) => code.textContent)).toContain(
      "npm",
    );
  });
});

describe("Markdown safety", () => {
  it("TC2: raw HTML never runs and creates no script element", () => {
    const { container } = render(
      <Markdown
        source={"Before <script>alert(1)</script> after\n\n<img src=x onerror=alert(1)>"}
      />,
    );
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("[onerror]")).toBeNull();
    expect(container.textContent).toContain("Before");
    expect(container.textContent).toContain("after");
  });

  it("TC2: a script written as text stays visible text", () => {
    const { container } = render(<Markdown source={"`<script>alert(1)</script>`"} />);
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("<script>alert(1)</script>");
  });

  it("TC3: a remote image makes no <img>, so no request, and shows the alt text and address", () => {
    const { container } = render(<Markdown source={"![x](https://example.com/a.png)"} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("x");
    expect(container.textContent).toContain("https://example.com/a.png");
  });

  it("a javascript: link is not clickable and keeps no javascript address", () => {
    const { container } = render(<Markdown source={"[click me](javascript:alert(1))"} />);
    expect(container.querySelector("a")).toBeNull();
    expect(container.innerHTML).not.toContain("javascript:");
    expect(container.textContent).toContain("click me");
  });

  it("an ordinary link stays plain text with its address, as before", () => {
    const { container } = render(
      <Markdown source={"See [the rules](https://example.com/rules)."} />,
    );
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toBe("See the rules (https://example.com/rules).");
  });

  it("an email written out shows once, without its mailto: address", () => {
    const { container } = render(<Markdown source={"Write to club@example.com today."} />);
    expect(container.textContent).toBe("Write to club@example.com today.");
  });
});

describe("Markdown citations", () => {
  it("calls back with each marker number and renders what it returns", () => {
    const cite = vi.fn((number: number) => <button type="button">source {number}</button>);
    render(<Markdown source={"Fees are due monthly [1]. Late fees apply [2][3]."} cite={cite} />);
    expect(cite.mock.calls.map(([number]) => number)).toEqual([1, 2, 3]);
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "source 1",
      "source 2",
      "source 3",
    ]);
  });

  it("finds markers in list items and table cells", () => {
    const cite = vi.fn((_number: number) => null);
    render(<Markdown source={"- one [4]\n\n| a |\n| - |\n| b [5] |"} cite={cite} />);
    expect(cite.mock.calls.map(([number]) => number)).toEqual([4, 5]);
  });

  it("keeps the marker as text when there is no matching citation", () => {
    const { container } = render(<Markdown source={"Fees [7]."} />);
    expect(container.textContent).toBe("Fees [7].");
  });

  it("leaves markers inside code alone", () => {
    const cite = vi.fn((_number: number) => null);
    render(<Markdown source={"`list[1]`"} cite={cite} />);
    expect(cite).not.toHaveBeenCalled();
  });
});

describe("Markdown while streaming", () => {
  it("keeps the elements of a finished block while the next one arrives", () => {
    const { container, rerender } = render(<Markdown source={"# Fees\n\nMembers"} streaming />);
    const heading = screen.getByRole("heading", { name: "Fees" });
    const text = heading.firstChild;

    rerender(<Markdown source={"# Fees\n\nMembers pay monthly.\n\n- one"} streaming />);
    const paragraph = container.querySelector("p");
    rerender(<Markdown source={"# Fees\n\nMembers pay monthly.\n\n- one\n- two"} streaming />);

    // The same nodes, not new ones that look alike: a new node would fade in again.
    expect(screen.getByRole("heading", { name: "Fees" })).toBe(heading);
    expect(heading.firstChild).toBe(text);
    expect(container.querySelector("p")).toBe(paragraph);
    expect(paragraph?.textContent).toBe("Members pay monthly.");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("does not read a finished block again when more text arrives", () => {
    const cite = vi.fn((_number: number) => null);
    const { rerender } = render(<Markdown source={"Done [1].\n\nNext"} cite={cite} streaming />);
    rerender(<Markdown source={"Done [1].\n\nNext block"} cite={cite} streaming />);
    rerender(<Markdown source={"Done [1].\n\nNext block grows"} cite={cite} streaming />);
    expect(cite).toHaveBeenCalledTimes(1);
  });
});

describe("Markdown ordered lists", () => {
  it("joins numbered items across blank lines into one list (CommonMark)", () => {
    const { container } = render(<Markdown source={"1. one\n\n2. two\n\n3. three"} />);
    const lists = container.querySelectorAll("ol");
    expect(lists).toHaveLength(1);
    expect(lists[0].querySelectorAll("li")).toHaveLength(3);
  });

  it("keeps the first number of a list that starts after a paragraph", () => {
    const { container } = render(<Markdown source={"Intro\n\n2. two\n3. three"} />);
    expect(container.querySelector("ol")?.getAttribute("start")).toBe("2");
  });
});
