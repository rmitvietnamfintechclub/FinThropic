import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminShell } from "./index";

vi.mock("next/navigation", () => ({ usePathname: () => "/admin/documents" }));

afterEach(cleanup);

const shell = () =>
  render(
    <AdminShell account={null} compactAccount={null}>
      Page
    </AdminShell>,
  );
const chatLink = (area: HTMLElement) => within(area).getByRole("link", { name: "Chat" });

describe("AdminShell menu", () => {
  it("lists Chat in the open sidebar, and it opens /chat", () => {
    shell();
    expect(chatLink(screen.getByRole("navigation", { name: "Admin" }))).toHaveAttribute(
      "href",
      "/chat",
    );
  });

  it("lists Chat in the icon strip of the closed sidebar", () => {
    shell();
    fireEvent.click(screen.getByRole("button", { name: "Close sidebar" }));
    expect(chatLink(screen.getByRole("navigation", { name: "Admin" }))).toHaveAttribute(
      "href",
      "/chat",
    );
  });

  it("lists Chat in the phone drawer", async () => {
    shell();
    fireEvent.click(screen.getByRole("button", { name: "Open sidebar" }));
    expect(chatLink(await screen.findByRole("dialog"))).toHaveAttribute("href", "/chat");
  });
});
