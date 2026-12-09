import { Prisma } from "@prisma/client";
import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { prisma } from "../db.js";
import { audit } from "../lib/audit.js";
import { LineError } from "../lib/lineDiff.js";
import { checkPasscode } from "../lib/passcode.js";
import { voidWithdrawalBody, withdrawBody } from "../lib/schemas.js";
import { canWithdraw } from "../lib/workflow.js";
import { wrap } from "../middleware/auth.js";
import { denied, fail, loadVisible } from "./sheetAccess.js";

/** Passcode-protected withdrawals from a sheet's expected Money Remit. Encoder and admin alike (on sheets they can see). */
export const withdrawalsRouter = Router();

// Wrong guesses must not be possible at speed; counted per signed-in person.
const guessLimit = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => `user-${req.user?.id ?? 0}`,
  message: { error: "Too many attempts. Wait a few minutes." },
});

/** Sends the passcode error itself and returns false when the passcode is not usable. */
async function passcodeAccepted(res: Response, given: string): Promise<boolean> {
  const check = await checkPasscode(given);
  if (check === "ok") return true;
  fail(res, check === "unset" ? 409 : 403, check === "unset" ? "No passcode is set yet. Set one in Settings first." : "That passcode is not correct.");
  return false;
}

/** The sheet row is locked first, so a save, a withdrawal and an approval never overwrite one another's figures. */
const lockSheet = (tx: Prisma.TransactionClient, id: number) => tx.$queryRaw`SELECT id FROM Report WHERE id = ${id} FOR UPDATE`;

async function handle(req: Request, res: Response, fn: (tx: Prisma.TransactionClient, sheetId: number) => Promise<void>) {
  const r = await loadVisible(req, res);
  if (!r || denied(res, canWithdraw(r.status))) return false;
  try {
    await prisma.$transaction(async (tx) => {
      await lockSheet(tx, r.id);
      const live = await tx.report.findUniqueOrThrow({ where: { id: r.id }, select: { status: true } });
      if (live.status === "APPROVED") throw new LineError("This sheet was just approved, so it is final. Reload.");
      await fn(tx, r.id);
    });
    return true;
  } catch (e) {
    if (e instanceof LineError) fail(res, e.status, e.message);
    else throw e;
    return false;
  }
}

withdrawalsRouter.post("/:id/withdrawals", guessLimit, wrap(async (req, res) => {
  const body = withdrawBody.safeParse(req.body);
  if (!body.success) return fail(res, 400, body.error.issues[0]!.message);
  if (!(await passcodeAccepted(res, body.data.passcode))) return;
  const amount = new Prisma.Decimal(body.data.amount);
  const done = await handle(req, res, async (tx, sheetId) => {
    const sheet = await tx.report.findUniqueOrThrow({ where: { id: sheetId }, select: { moneyRemit: true, totalWithdrawn: true } });
    if (amount.gt(sheet.moneyRemit)) throw new LineError(`You can withdraw at most the expected Money Remit (₱ ${sheet.moneyRemit.toFixed(2)}).`, 400);
    const w = await tx.withdrawal.create({ data: { reportId: sheetId, amount, reason: body.data.reason, createdById: req.user!.id } });
    const after = sheet.moneyRemit.minus(amount);
    await tx.report.update({ where: { id: sheetId }, data: { totalWithdrawn: sheet.totalWithdrawn.plus(amount), moneyRemit: after } });
    await audit(tx, req.user!.id, "WITHDRAW", sheetId, { withdrawalId: w.id, amount: amount.toFixed(2), reason: body.data.reason, moneyRemitAfter: after.toFixed(2) });
  });
  if (done) res.status(201).json({ ok: true });
}));

withdrawalsRouter.post("/:id/withdrawals/:wid/void", guessLimit, wrap(async (req, res) => {
  const body = voidWithdrawalBody.safeParse(req.body);
  if (!body.success) return fail(res, 400, body.error.issues[0]!.message);
  const wid = Number(req.params.wid);
  if (!Number.isInteger(wid) || wid < 1) return fail(res, 400, "Bad withdrawal id.");
  if (!(await passcodeAccepted(res, body.data.passcode))) return;
  const done = await handle(req, res, async (tx, sheetId) => {
    const w = await tx.withdrawal.findFirst({ where: { id: wid, reportId: sheetId } });
    if (!w) throw new LineError("Withdrawal not found.", 400);
    if (w.voidedAt) throw new LineError("That withdrawal was already cancelled.");
    const sheet = await tx.report.findUniqueOrThrow({ where: { id: sheetId }, select: { moneyRemit: true, totalWithdrawn: true } });
    await tx.withdrawal.update({ where: { id: wid }, data: { voidedAt: new Date(), voidedById: req.user!.id, voidReason: body.data.reason } });
    const after = sheet.moneyRemit.plus(w.amount);
    await tx.report.update({ where: { id: sheetId }, data: { totalWithdrawn: sheet.totalWithdrawn.minus(w.amount), moneyRemit: after } });
    await audit(tx, req.user!.id, "WITHDRAW_VOID", sheetId, { withdrawalId: wid, amount: w.amount.toFixed(2), reason: body.data.reason, moneyRemitAfter: after.toFixed(2) });
  });
  if (done) res.json({ ok: true });
}));
