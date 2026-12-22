import { describe, expect, it, vi } from "vitest";
import { RosterColumnsError } from "../errors";
import type { RosterRowDto } from "@/contracts/accounts.dto";
import type { RosterService } from "../interfaces/accounts.interface";
import { createRosterController } from "./roster.controller";

const context = {
  requestId: "r1",
  session: { userId: "admin-1", role: "admin" as const, accessToken: "tok" },
};
const post = (body: unknown) =>
  new Request("http://localhost/api/users/import", { method: "POST", body: JSON.stringify(body) });
const row: RosterRowDto = {
  line: 2,
  name: "A",
  email: "a@rmit.edu.vn",
  role: "member",
  state: "new",
  reason: null,
};

function setup() {
  const service = {
    preview: vi.fn<RosterService["preview"]>().mockResolvedValue([row]),
    save: vi
      .fn<RosterService["save"]>()
      .mockResolvedValue({ created: 1, existing: 0, invalid: [] }),
  };
  return { service, controller: createRosterController(service) };
}

describe("roster controller (#497)", () => {
  it("answers the preview, and saves as the Admin of the session", async () => {
    const { service, controller } = setup();
    const preview = await controller.preview(post({ csv: "x" }), context);
    expect(preview.headers.get("cache-control")).toBe("no-store");
    expect(await preview.json()).toEqual({ rows: [row] });
    const saved = await controller.save(post({ csv: "x", actorId: "someone-else" }), context);
    expect(await saved.json()).toEqual({ created: 1, existing: 0, invalid: [] });
    expect(service.save).toHaveBeenCalledWith("admin-1", "x");
  });

  it("answers 400 when a column is missing", async () => {
    const { service, controller } = setup();
    service.preview.mockRejectedValue(new RosterColumnsError());
    service.save.mockRejectedValue(new RosterColumnsError());
    expect((await controller.preview(post({ csv: "x" }), context)).status).toBe(400);
    expect((await controller.save(post({ csv: "x" }), context)).status).toBe(400);
  });

  it("refuses a body without a CSV before the service is called", async () => {
    const { service, controller } = setup();
    await expect(controller.save(post({}), context)).rejects.toMatchObject({ name: "ZodError" });
    expect(service.save).not.toHaveBeenCalled();
  });
});
