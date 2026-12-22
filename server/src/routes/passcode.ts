import bcrypt from "bcryptjs";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { prisma } from "../db.js";
import { checkPasscode, hashPasscode, isPasscodeSet, savePasscode } from "../lib/passcode.js";
import { changePasscodeBody } from "../lib/schemas.js";
import { securityLog } from "../lib/securityLog.js";
import { requireAuth, requireRole, wrap } from "../middleware/auth.js";
import { requirePasswordChanged } from "../middleware/passwordGate.js";
import { fail } from "./sheetAccess.js";

/** The shared withdraw passcode: anyone signed in can see whether one is set and change it (settings screen). */
export const passcodeRouter = Router();
passcodeRouter.use(requireAuth, requirePasswordChanged);

const guessLimit = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => `user-${req.user?.id ?? 0}`,
  message: { error: "Too many attempts. Wait a few minutes." },
});

passcodeRouter.get("/", wrap(async (_req, res) => {
  res.json({ set: await isPasscodeSet() });
}));

/**
 * First time: any signed-in person confirms with their account password. Afterwards: the current passcode, or an admin's
 * own account password (the way back in when the passcode is forgotten).
 */
passcodeRouter.put("/", guessLimit, wrap(async (req, res) => {
  const body = changePasscodeBody.safeParse(req.body);
  if (!body.success) return fail(res, 400, body.error.issues[0]!.message);
  const { newPasscode, currentPasscode, password } = body.data;
  const me = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  const passwordOk = !!password && (await bcrypt.compare(password, me.passwordHash));
  const set = await isPasscodeSet();
  const allowed = set
    ? (!!currentPasscode && (await checkPasscode(currentPasscode)) === "ok") || (me.role === "ADMIN" && passwordOk)
    : passwordOk;
  if (!allowed) {
    await securityLog(prisma, me.id, "PASSCODE_FAILED", "Setting");
    return fail(res, 403, set ? "Enter the current passcode (an admin can use their account password instead)." : "Enter your account password to set the first passcode.");
  }
  const hash = await hashPasscode(newPasscode);
  await prisma.$transaction(async (tx) => {
    await savePasscode(tx, hash, me.id);
    await tx.auditLog.create({ data: { userId: me.id, action: set ? "PASSCODE_CHANGE" : "PASSCODE_SET", entity: "Setting", entityId: 0, detail: null } });
  });
  res.json({ set: true });
}));

/** Admin only: replace the passcode without knowing the old one, confirmed with the admin's own account password. */
passcodeRouter.post("/reset", requireRole("ADMIN"), guessLimit, wrap(async (req, res) => {
  const body = changePasscodeBody.safeParse(req.body);
  if (!body.success) return fail(res, 400, body.error.issues[0]!.message);
  const me = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (!body.data.password || !(await bcrypt.compare(body.data.password, me.passwordHash))) {
    await securityLog(prisma, me.id, "PASSCODE_FAILED", "Setting");
    return fail(res, 403, "Your account password is not correct.");
  }
  const hash = await hashPasscode(body.data.newPasscode);
  await prisma.$transaction(async (tx) => {
    await savePasscode(tx, hash, me.id);
    await tx.auditLog.create({ data: { userId: me.id, action: "PASSCODE_RESET", entity: "Setting", entityId: 0, detail: null } });
  });
  res.json({ set: true });
}));
