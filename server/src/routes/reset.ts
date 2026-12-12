import bcrypt from "bcryptjs";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { prisma } from "../db.js";
import { createBackup, isRestoring } from "../lib/backup.js";
import { requireAuth, requireRole, wrap } from "../middleware/auth.js";
import { requirePasswordChanged } from "../middleware/passwordGate.js";

/**
 * Fresh start (admin only): clears the day-to-day records so the system can begin again.
 * Cleared: sheets, expense and sale lines, deposits, withdrawals, receipt records and phone-upload links.
 * Kept: accounts, settings and the withdraw passcode, slip numbers, exports, form prints and the whole audit log (append-only).
 * Receipt FILES on disk are never deleted. A full backup (with receipts) is written first, and it can be restored to undo this.
 */
export const resetRouter = Router();
resetRouter.use(requireAuth, requirePasswordChanged, requireRole("ADMIN"));

const body = z.object({
  password: z.string().min(1, "Enter your password."),
  confirm: z.literal("RESET", { message: "Type RESET to confirm." }),
});

const limit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false, message: { error: "Too many attempts. Wait a few minutes." } });
let running = false;

resetRouter.post("/", limit, wrap(async (req, res) => {
  const b = body.safeParse(req.body);
  if (!b.success) return void res.status(400).json({ error: b.error.issues[0]?.message ?? "Check the form." });
  const me = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (!me || !(await bcrypt.compare(b.data.password, me.passwordHash))) return void res.status(403).json({ error: "That password is not correct." });
  if (running || isRestoring()) return void res.status(409).json({ error: "A reset or restore is already running." });
  running = true;
  try {
    // If the backup cannot be written, nothing is cleared.
    const backup = await createBackup("manual", "full", true);
    const counts = await prisma.$transaction(async (tx) => {
      const c = {
        captureTokens: (await tx.captureToken.deleteMany()).count,
        receipts: (await tx.proofFile.deleteMany()).count,
        withdrawals: (await tx.withdrawal.deleteMany()).count,
        deposits: (await tx.cashInLine.deleteMany()).count,
        expenses: (await tx.expenseLine.deleteMany()).count,
        sales: (await tx.incomeLine.deleteMany()).count,
        sheets: (await tx.report.deleteMany()).count,
      };
      await tx.auditLog.create({ data: { userId: req.user!.id, action: "RESET", entity: "System", entityId: 0, detail: JSON.stringify({ ...c, backup: backup.name }) } });
      return c;
    }, { timeout: 120_000, maxWait: 10_000 });
    res.json({ counts, backup: backup.name });
  } finally {
    running = false;
  }
}));
