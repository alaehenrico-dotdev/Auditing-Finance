import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { prisma } from "../db.js";
import { isEmail } from "../lib/email.js";
import { getNotifyEmail, saveNotifyEmail, sendTestEmail, smtpConfigured } from "../lib/mailer.js";
import { requireAuth, requireRole, wrap } from "../middleware/auth.js";
import { requirePasswordChanged } from "../middleware/passwordGate.js";
import { fail } from "./sheetAccess.js";

/** Where the "a sheet was submitted" email goes. Admin only; set in Settings. */
export const notifyRouter = Router();
notifyRouter.use(requireAuth, requirePasswordChanged, requireRole("ADMIN"));

const limit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => `user-${req.user?.id ?? 0}`, message: { error: "Too many attempts. Wait a few minutes." } });
const body = z.object({ email: z.string().trim().refine((v) => v === "" || isEmail(v), "Enter a valid email address.") });

notifyRouter.get("/", wrap(async (_req, res) => {
  res.json({ email: await getNotifyEmail(), smtp: smtpConfigured() });
}));

notifyRouter.put("/", wrap(async (req, res) => {
  const b = body.safeParse(req.body);
  if (!b.success) return fail(res, 400, b.error.issues[0]!.message);
  await prisma.$transaction(async (tx) => {
    await saveNotifyEmail(tx, b.data.email, req.user!.id);
    await tx.auditLog.create({ data: { userId: req.user!.id, action: "NOTIFY_EMAIL", entity: "Setting", entityId: 0, detail: JSON.stringify({ email: b.data.email || null }) } });
  });
  res.json({ email: b.data.email, smtp: smtpConfigured() });
}));

notifyRouter.post("/test", limit, wrap(async (_req, res) => {
  const to = await getNotifyEmail();
  if (!to) return fail(res, 400, "Save an email address first.");
  if (!smtpConfigured()) return fail(res, 400, "Email sending is not set up on the server (SMTP_HOST).");
  try { await sendTestEmail(to); } catch (e) { return fail(res, 502, `The mail server refused it: ${e instanceof Error ? e.message : "unknown error"}`); }
  res.json({ ok: true });
}));
