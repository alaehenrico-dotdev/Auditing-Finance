import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { requirePasswordChanged } from "./passwordGate.js";

function run(user: unknown) {
  const next = vi.fn();
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  requirePasswordChanged({ user } as Request, { status } as unknown as Response, next);
  return { next, status, json };
}

describe("requirePasswordChanged", () => {
  it("blocks a user who must change their password", () => {
    const r = run({ id: 1, mustChangePassword: true });
    expect(r.next).not.toHaveBeenCalled();
    expect(r.status).toHaveBeenCalledWith(403);
    expect(r.json.mock.calls[0][0].code).toBe("PASSWORD_CHANGE_REQUIRED");
  });
  it("lets everyone else through", () => {
    expect(run({ id: 1, mustChangePassword: false }).next).toHaveBeenCalled();
    expect(run({ id: 1 }).next).toHaveBeenCalled();
  });
});
