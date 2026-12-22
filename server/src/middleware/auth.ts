import type { NextFunction, Request, RequestHandler, Response } from "express";
import { createHash } from "node:crypto";
import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { prisma } from "../db.js";
import { SESSION_HOURS } from "../lib/sessions.js";
import type { Role } from "../lib/workflow.js";

export interface AuthUser { id: number; name: string; username: string; role: Role; mustChangePassword: boolean }

declare module "express-serve-static-core" {
  interface Request { user?: AuthUser; sessionId?: string }
}

/** A short fingerprint of the stored password hash. It rides in the token, so changing the password ends every older session. */
export const passwordVersion = (passwordHash: string) => createHash("sha256").update(passwordHash).digest("hex").slice(0, 16);

export function signToken(user: AuthUser, passwordHash: string, sid: string): string {
  return jwt.sign({ sub: String(user.id), role: user.role, pv: passwordVersion(passwordHash), sid }, config.jwtSecret, { algorithm: "HS256", expiresIn: `${SESSION_HOURS}h` });
}

/** Verifies the bearer token, then re-reads the user so a deactivated account stops working at once. */
export const requireAuth: RequestHandler = async (req, res, next) => {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return void res.status(401).json({ error: "Not signed in." });
  let payload: { sub: string; pv?: string; sid?: string };
  try {
    payload = jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] }) as typeof payload;
  } catch {
    return void res.status(401).json({ error: "Session expired. Please sign in again." });
  }
  try {
    const [user, s] = await Promise.all([
      prisma.user.findUnique({ where: { id: Number(payload.sub) } }),
      payload.sid ? prisma.session.findUnique({ where: { id: payload.sid } }) : null,
    ]);
    if (!user || !user.active) return void res.status(401).json({ error: "Account is not active." });
    if (payload.pv !== passwordVersion(user.passwordHash)) return void res.status(401).json({ error: "Session expired. Please sign in again." });
    // A token from before devices were tracked has no sid and lives out its 12 hours; every newer one must match a live session.
    if (payload.sid) {
      if (!s || s.userId !== user.id || s.revokedAt) return void res.status(401).json({ error: "This device was signed out. Please sign in again." });
      // At most one write a minute per device.
      if (Date.now() - s.lastSeenAt.getTime() > 60_000) await prisma.session.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } });
      req.sessionId = s.id;
    }
    req.user = { id: user.id, name: user.name, username: user.username, role: user.role, mustChangePassword: user.mustChangePassword };
    next();
  } catch (e) {
    // A database problem is not a bad sign-in: a 401 here would sign everyone out.
    next(e);
  }
};

export const requireRole = (...roles: Role[]): RequestHandler => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) return void res.status(403).json({ error: "You do not have access to this." });
  next();
};

/** Express 4 does not catch rejected promises; this forwards them to the error handler. */
export const wrap = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => void fn(req, res, next).catch(next);
