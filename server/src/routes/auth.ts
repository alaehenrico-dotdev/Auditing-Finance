import bcrypt from "bcryptjs";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { prisma } from "../db.js";
import { passwordProblem } from "../lib/password.js";
import { changePasswordBody, loginBody } from "../lib/schemas.js";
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
  if (!user || !user.active || !ok) return void res.status(401).json({ error: "Wrong username or password." });
  const u = { id: user.id, name: user.name, username: user.username, role: user.role, mustChangePassword: user.mustChangePassword };
  res.json({ token: signToken(u, user.passwordHash), user: u });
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
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: false } });
    // Append-only trail of who changed a password and when. The password itself is never logged.
    await tx.auditLog.create({ data: { userId: user.id, action: "PASSWORD_CHANGE", entity: "User", entityId: user.id, detail: null } });
  });
  // The old token no longer matches the new password, so this person gets a fresh one and stays signed in.
  const next = { ...me, mustChangePassword: false };
  res.json({ token: signToken(next, passwordHash), user: next });
}));
