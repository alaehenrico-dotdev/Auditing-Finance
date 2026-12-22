import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireAuth, signToken } from "./auth.js";

const db = vi.hoisted(() => ({ user: { findUnique: vi.fn() }, session: { findUnique: vi.fn(), update: vi.fn() } }));
vi.mock("../db.js", () => ({ prisma: db }));
vi.mock("../config.js", () => ({ config: { jwtSecret: "test-secret-0123456789-0123456789-0123456789" } }));

const person = { id: 7, name: "Ana", username: "ana", role: "ENCODER" as const, mustChangePassword: false };
const stored = { ...person, active: true, passwordHash: "hash" };
const live = { id: "s1", userId: 7, revokedAt: null, lastSeenAt: new Date() };

async function run(token: string) {
  const next = vi.fn();
  const status = vi.fn(() => ({ json: vi.fn() }));
  const req = { headers: { authorization: `Bearer ${token}` } } as Request;
  await (requireAuth(req, { status } as unknown as Response, next) as unknown as Promise<void>);
  return { next, status, req };
}

describe("requireAuth", () => {
  beforeEach(() => { db.user.findUnique.mockResolvedValue(stored); db.session.findUnique.mockResolvedValue(live); });

  it("lets a live session through", async () => {
    const r = await run(signToken(person, "hash", "s1"));
    expect(r.next).toHaveBeenCalledWith();
    expect(r.req.user?.id).toBe(7);
  });
  it("answers 401 to a bad token, a changed password and a signed-out device", async () => {
    expect((await run("nonsense")).status).toHaveBeenCalledWith(401);
    expect((await run(signToken(person, "old hash", "s1"))).status).toHaveBeenCalledWith(401);
    db.session.findUnique.mockResolvedValue({ ...live, revokedAt: new Date() });
    expect((await run(signToken(person, "hash", "s1"))).status).toHaveBeenCalledWith(401);
  });
  it("does not sign the person out when the database is down", async () => {
    const down = new Error("Can't reach database server");
    db.user.findUnique.mockRejectedValue(down);
    const r = await run(signToken(person, "hash", "s1"));
    expect(r.status).not.toHaveBeenCalled();
    expect(r.next).toHaveBeenCalledWith(down);
  });
});
