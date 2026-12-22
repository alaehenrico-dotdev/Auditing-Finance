import { Prisma } from "@prisma/client";
import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { prisma } from "../db.js";
import { audit } from "../lib/audit.js";
import { adjustProblem } from "../lib/cashCarry.js";
import { LineError } from "../lib/lineDiff.js";
import { alreadyRecorded } from "../lib/requestKey.js";
import { securityLog } from "../lib/securityLog.js";
import { lockSheet } from "../lib/sheetLock.js";
import { checkPasscode } from "../lib/passcode.js";
import { isCashSource, owedBalance } from "../lib/reimbursement.js";
import { voidWithdrawalBody, withdrawBody } from "../lib/schemas.js";
import { canWithdraw } from "../lib/workflow.js";
import { wrap } from "../middleware/auth.js";
import { denied, fail, loadVisible } from "./sheetAccess.js";

/**
 * Passcode-protected withdrawals from a sheet's expected Money Remit. Encoder and admin alike (on sheets they can see).
 * On the latest approved sheet the cash really on hand (what the admin received) moves with it, so the next day starts right.
 */
export const withdrawalsRouter = Router();

// Wrong guesses must not be possible at speed; counted per signed-in person. Only failures count, so a busy day of real withdrawals never locks anyone out.
export const guessLimit = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, skipSuccessfulRequests: true,
  keyGenerator: (req) => `user-${req.user?.id ?? 0}`,
  message: { error: "Too many attempts. Wait a few minutes." },
});

/** Sends the passcode error itself and returns false when the passcode is not usable. */
export async function passcodeAccepted(res: Response, given: string): Promise<boolean> {
  const check = await checkPasscode(given);
  if (check === "ok") return true;
  if (check === "wrong") await securityLog(prisma, res.req.user!.id, "PASSCODE_FAILED", "Setting");
  fail(res, check === "unset" ? 409 : 403, check === "unset" ? "No passcode is set yet. Set one in Settings first." : "That passcode is not correct.");
  return false;
}

async function handle(req: Request, res: Response, fn: (tx: Prisma.TransactionClient, sheetId: number, approved: boolean) => Promise<void>) {
  const r = await loadVisible(req, res);
  if (!r || denied(res, canWithdraw(r.status, await adjustProblem(prisma, r)))) return false;
  try {
    await prisma.$transaction(async (tx) => {
      await lockSheet(tx, r.id);
      const live = await tx.report.findUniqueOrThrow({ where: { id: r.id }, select: { status: true, reportDate: true } });
      const approved = live.status === "APPROVED";
      // Approved a moment ago (or a later day was approved or published meanwhile): refused here, under the lock.
      if (approved && r.status !== "APPROVED") throw new LineError("This sheet was just approved, so it is final. Reload.");
      const problem = await adjustProblem(tx, { id: r.id, ...live });
      if (problem) throw new LineError(problem);
      await fn(tx, r.id, approved);
    });
    return true;
  } catch (e) {
    if (e instanceof LineError) fail(res, e.status, e.message);
    else throw e;
    return false;
  }
}

/**
 * The overspent expense a withdrawal pays back, checked under a lock on that line so two payouts (on different sheets) cannot
 * together pay more than is owed. The person must be allowed to see the expense's sheet, like everywhere else.
 */
async function owedLine(tx: Prisma.TransactionClient, id: number, user: { id: number; role: string }, amount: Prisma.Decimal) {
  await tx.$queryRaw`SELECT id FROM ExpenseLine WHERE id = ${id} FOR UPDATE`;
  const line = await tx.expenseLine.findUnique({ where: { id }, include: { report: { select: { status: true, preparedById: true } }, reimbursements: { select: { amount: true, voidedAt: true } } } });
  const visible = line && (user.role === "ADMIN" ? line.report.status !== "DRAFT" : line.report.preparedById === user.id);
  if (!line || !visible) throw new LineError("Expense not found.", 400);
  const left = owedBalance(line.status === "DONE" ? line.owedAmount : 0, line.reimbursements);
  if (left.lte(0)) throw new LineError("Nothing is owed for that expense.", 400);
  if (amount.gt(left)) throw new LineError(`Only ₱ ${left.toFixed(2)} is still owed for that expense.`, 400);
  return { id: line.id, lineNo: line.lineNo, name: line.name, left };
}

withdrawalsRouter.post("/:id/withdrawals", guessLimit, wrap(async (req, res) => {
  const body = withdrawBody.safeParse(req.body);
  if (!body.success) return fail(res, 400, body.error.issues[0]!.message);
  if (!(await passcodeAccepted(res, body.data.passcode))) return;
  const amount = new Prisma.Decimal(body.data.amount);
  const { requestKey } = body.data;
  const done = await handle(req, res, async (tx, sheetId, approved) => {
    if (await alreadyRecorded(tx, req.user!.id, sheetId, ["WITHDRAW", "PAYBACK"], requestKey, amount)) return;
    const sheet = await tx.report.findUniqueOrThrow({ where: { id: sheetId }, select: { moneyRemit: true, totalWithdrawn: true, receivedCash: true } });
    const cash = isCashSource(body.data.source);
    const available = approved ? sheet.receivedCash ?? sheet.moneyRemit : sheet.moneyRemit;
    if (cash && amount.gt(available)) throw new LineError(`You can withdraw at most ${approved ? "the cash received" : "the expected Money Remit"} (₱ ${available.toFixed(2)}).`, 400);
    const paysBack = body.data.expenseLineId ? await owedLine(tx, body.data.expenseLineId, req.user!, amount) : null;
    const w = await tx.withdrawal.create({ data: { reportId: sheetId, amount, reason: body.data.reason, createdById: req.user!.id, expenseLineId: paysBack?.id ?? null, source: body.data.source } });
    // Paid another way: recorded on the expense, but no cash leaves this sheet, so its figures stay as they are.
    const after = cash ? sheet.moneyRemit.minus(amount) : sheet.moneyRemit;
    if (cash) await tx.report.update({ where: { id: sheetId }, data: { totalWithdrawn: sheet.totalWithdrawn.plus(amount), moneyRemit: after, ...(approved && sheet.receivedCash ? { receivedCash: sheet.receivedCash.minus(amount) } : {}) } });
    const reimbursement = paysBack ? { expenseLineId: paysBack.id, lineNo: paysBack.lineNo, name: paysBack.name, stillOwed: paysBack.left.minus(amount).toFixed(2) } : undefined;
    await audit(tx, req.user!.id, cash ? "WITHDRAW" : "PAYBACK", sheetId, { withdrawalId: w.id, amount: amount.toFixed(2), reason: body.data.reason, source: body.data.source, ...(cash ? { moneyRemitAfter: after.toFixed(2) } : {}), ...(reimbursement ? { reimbursement } : {}), ...(requestKey ? { requestKey } : {}), ...(approved ? { afterApproval: true } : {}) });
  });
  if (done) res.status(201).json({ ok: true });
}));

withdrawalsRouter.post("/:id/withdrawals/:wid/void", guessLimit, wrap(async (req, res) => {
  const body = voidWithdrawalBody.safeParse(req.body);
  if (!body.success) return fail(res, 400, body.error.issues[0]!.message);
  const wid = Number(req.params.wid);
  if (!Number.isInteger(wid) || wid < 1) return fail(res, 400, "Bad withdrawal id.");
  if (!(await passcodeAccepted(res, body.data.passcode))) return;
  const done = await handle(req, res, async (tx, sheetId, approved) => {
    const w = await tx.withdrawal.findFirst({ where: { id: wid, reportId: sheetId } });
    if (!w) throw new LineError("Withdrawal not found.", 400);
    if (w.voidedAt) throw new LineError("That withdrawal was already cancelled.");
    const sheet = await tx.report.findUniqueOrThrow({ where: { id: sheetId }, select: { moneyRemit: true, totalWithdrawn: true, receivedCash: true } });
    await tx.withdrawal.update({ where: { id: wid }, data: { voidedAt: new Date(), voidedById: req.user!.id, voidReason: body.data.reason } });
    const cash = isCashSource(w.source);
    const after = cash ? sheet.moneyRemit.plus(w.amount) : sheet.moneyRemit;
    if (cash) await tx.report.update({ where: { id: sheetId }, data: { totalWithdrawn: sheet.totalWithdrawn.minus(w.amount), moneyRemit: after, ...(approved && sheet.receivedCash ? { receivedCash: sheet.receivedCash.plus(w.amount) } : {}) } });
    await audit(tx, req.user!.id, cash ? "WITHDRAW_VOID" : "PAYBACK_VOID", sheetId, { withdrawalId: wid, amount: w.amount.toFixed(2), reason: body.data.reason, source: w.source, ...(cash ? { moneyRemitAfter: after.toFixed(2) } : {}), ...(approved ? { afterApproval: true } : {}) });
  });
  if (done) res.json({ ok: true });
}));
