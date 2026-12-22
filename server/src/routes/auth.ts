import bcrypt from "bcryptjs";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { prisma } from "../db.js";
import { passwordProblem } from "../lib/password.js";
import { changePasswordBody, loginBody } from "../lib/schemas.js";
import { securityLog } from "../lib/securityLog.js";
import { createSession, deviceLabel, sessionCutoff } from "../lib/sessions.js";
import { requireAuth, signToken, wrap } from "../middleware/auth.js";

export const authRouter = Router();

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: { error: "Too many attempts. Try again later." } });

// Guessing one account's password from many addresses is slowed down too.
const byUsername = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10, skipSuccessfulRequests: true, standardHeaders: false, legacyHeaders: false,
  keyGenerator: (req) => `u:${String((req.body as { username?: unknown } | undefined)?.username ?? "").trim().toLowerCase().slice(0, 60)}`,
  validate: { keyGeneratorIpFallback: false },
  message: { error: "Too many attempts. Try again later." },
});

// Compared against when the username does not exist, so response time doesn't reveal valid usernames.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);

authRouter.post("/login", limiter, byUsername, wrap(async (req, res) => {
  const body = loginBody.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: "Enter your username and password." });
  const user = await prisma.user.findUnique({ where: { username: body.data.username } });
  const ok = await bcrypt.compare(body.data.password, user?.passwordHash ?? DUMMY_HASH);
  const device = deviceLabel(String(req.headers["user-agent"] ?? ""));
  if (!user || !user.active || !ok) {
    console.warn(`Failed sign-in from ${req.ip ?? "unknown"}`);
    // Not awaited: a slower answer for a real username would reveal that it exists.
    if (user) securityLog(prisma, user.id, "LOGIN_FAILED", "User", user.id, { device }).catch((e) => console.error("Could not record a failed sign-in:", e));
    return void res.status(401).json({ error: "Wrong username or password." });
  }
  const u = { id: user.id, name: user.name, username: user.username, role: user.role, mustChangePassword: user.mustChangePassword };
  const sid = await prisma.$transaction(async (tx) => {
    await securityLog(tx, user.id, "LOGIN", "User", user.id, { device });
    return createSession(tx, user.id, req);
  });
  res.json({ token: signToken(u, user.passwordHash, sid), user: u });
}));

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});

const changeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: { error: "Too many attempts. Try again later." } });

/** The person replaces their password. Allowed while mustChangePassword is set (it is how that flag gets cleared). */
authRouter.post("/change-password", requireAuth, changeLimiter, wrap(async (req, res) => {
  const body = changePasswordBody.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: "Enter your current and new password." });
  const me = req.user!;
  const user = await prisma.user.findUnique({ where: { id: me.id } });
  if (!user || !(await bcrypt.compare(body.data.currentPassword, user.passwordHash))) {
    return void res.status(400).json({ error: "Your current password is wrong." });
  }
  const problem = passwordProblem(body.data.newPassword, body.data.currentPassword, user.username);
  if (problem) return void res.status(400).json({ error: problem });

  const passwordHash = await bcrypt.hash(body.data.newPassword, 12);
  const sid = await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: false } });
    // Every older token stops matching the new password; mark those devices signed out too, then record this one.
    await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    // Append-only trail of who changed a password and when. The password itself is never logged.
    await tx.auditLog.create({ data: { userId: user.id, action: "PASSWORD_CHANGE", entity: "User", entityId: user.id, detail: null } });
    return createSession(tx, user.id, req);
  });
  // The old token no longer matches the new password, so this person gets a fresh one and stays signed in.
  const next = { ...me, mustChangePassword: false };
  res.json({ token: signToken(next, passwordHash, sid), user: next });
}));

// ---- signed-in devices ------------------------------------------------------------------------

/** The caller's live sign-ins, newest activity first. */
authRouter.get("/sessions", requireAuth, wrap(async (req, res) => {
  const rows = await prisma.session.findMany({ where: { userId: req.user!.id, revokedAt: null, createdAt: { gt: sessionCutoff() } }, orderBy: { lastSeenAt: "desc" } });
  res.json({ sessions: rows.map((s) => ({ id: s.id, device: s.device, ip: s.ip, createdAt: s.createdAt, lastSeenAt: s.lastSeenAt, current: s.id === req.sessionId })) });
}));

/** Signs one of the caller's own devices out (and the caller's own, if it is that one). */
authRouter.delete("/sessions/:id", requireAuth, wrap(async (req, res) => {
  const me = req.user!;
  const done = await prisma.$transaction(async (tx) => {
    const n = await tx.session.updateMany({ where: { id: String(req.params.id), userId: me.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (n.count) await tx.auditLog.create({ data: { userId: me.id, action: "SESSION_REVOKE", entity: "User", entityId: me.id, detail: JSON.stringify({ own: String(req.params.id) === req.sessionId }) } });
    return n.count;
  });
  if (!done) return void res.status(404).json({ error: "That device is already signed out." });
  res.json({ ok: true });
}));

/** Signs out every other device, keeping this one. */
authRouter.post("/sessions/revoke-others", requireAuth, wrap(async (req, res) => {
  const me = req.user!;
  const count = await prisma.$transaction(async (tx) => {
    const n = await tx.session.updateMany({ where: { userId: me.id, revokedAt: null, ...(req.sessionId ? { id: { not: req.sessionId } } : {}) }, data: { revokedAt: new Date() } });
    if (n.count) await tx.auditLog.create({ data: { userId: me.id, action: "SESSION_REVOKE", entity: "User", entityId: me.id, detail: JSON.stringify({ others: n.count }) } });
    return n.count;
  });
  res.json({ signedOut: count });
}));

/** Ends this device's sign-in on the server too, so the token cannot be reused. */
authRouter.post("/logout", requireAuth, wrap(async (req, res) => {
  if (req.sessionId) await prisma.session.updateMany({ where: { id: req.sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
  res.json({ ok: true });
}));
