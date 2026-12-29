import { Prisma } from "@prisma/client";
import { Router, type Request, type Response } from "express";
import { prisma } from "../db.js";
import { audit } from "../lib/audit.js";
import { computeReport, countsAsCash, expectedRemit } from "../lib/reportMath.js";
import { alreadyRecorded } from "../lib/requestKey.js";
import { lockSheet } from "../lib/sheetLock.js";
import { diffSave } from "../lib/saveDiff.js";
import { resolveIncomeSlips } from "../lib/incomeSlips.js";
import { expenseDto, incomeDto, reportInclude, summaryInclude, toDto, toSummary } from "../lib/reportDto.js";
import { LineError, planExpenseSave, planIncomeSave } from "../lib/lineDiff.js";
import { displayName, type ProofKind } from "../lib/proofFile.js";
import { BadImage, optimizeProof } from "../lib/proofImage.js";
import { removeFiles, writeProof } from "../lib/proofStore.js";
import { readUpload, sniffUpload } from "../lib/uploadTemp.js";
import { formatSlip, parseSlipNumber } from "../lib/slipNumber.js";
import { adjustProblem, decideStarting, previousSheet, startingAudit, startingFor, type StartingChoice } from "../lib/cashCarry.js";
import { notifySheetSubmitted } from "../lib/mailer.js";
import { removeExpenseLines } from "../lib/expenseRemoval.js";
import { overspendProblem } from "../lib/reimbursement.js";
import { dateRange, sheetSearch } from "../lib/sheetSearch.js";
import { varianceNote } from "../lib/variance.js";
import { approveBody, cashInBody, createBody, incomeDoneBody, dropBlankLines, isRealDate, liquidateBody, publishProblems, reasonBody, saveBody, settleBody, type SaveBody } from "../lib/schemas.js";
import { canApprove, canEdit, canPublish, canReopen, canReturn, type Check } from "../lib/workflow.js";
import { requireAuth, requireRole, wrap } from "../middleware/auth.js";
import { requirePasswordChanged } from "../middleware/passwordGate.js";
import { proofUpload } from "../middleware/upload.js";
import { config } from "../config.js";
import { livePhotos } from "../lib/reportDto.js";
import { lineProofsRouter } from "./lineProofs.js";
import { guessLimit, passcodeAccepted, withdrawalsRouter } from "./withdrawals.js";
import { denied, fail, load, loadVisible, syncOpening } from "./sheetAccess.js";

export const reportsRouter = Router();
reportsRouter.use(requireAuth, requirePasswordChanged);
reportsRouter.use(lineProofsRouter);
reportsRouter.use(withdrawalsRouter);

const toDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
/** Sheet number as people read it: the Nth sheet made. Database ids skip numbers (test or failed inserts), so they are never shown. */
async function numbered<T extends { id: number; reportDate: string; status: string; allowance: string; startingChoice: StartingChoice | null }>(d: T) {
  const [no, starting, problem] = await Promise.all([
    prisma.report.count({ where: { id: { lte: d.id } } }),
    startingFor(prisma, { id: d.id, reportDate: toDate(d.reportDate), allowance: new Prisma.Decimal(d.allowance), startingChoice: d.startingChoice }),
    adjustProblem(prisma, { id: d.id, status: d.status, reportDate: toDate(d.reportDate) }),
  ]);
  return {
    ...d, no,
    startingMode: starting.mode,
    startingFrom: starting.previous && { date: starting.previous.date.toISOString().slice(0, 10), amount: starting.previous.amount.toFixed(2), approved: starting.previous.kind === "APPROVED" },
    // True only for the latest approved sheet: cash can still be withdrawn or deposited there.
    canAdjust: d.status === "APPROVED" && problem === "",
  };
}

/** The same numbers for a whole page of rows in one query (instead of one count per row). */
async function numberedMany<T extends { id: number }>(rows: T[]): Promise<(T & { no: number })[]> {
  if (!rows.length) return [];
  const upTo = await prisma.report.findMany({ where: { id: { lte: Math.max(...rows.map((r) => r.id)) } }, select: { id: true }, orderBy: { id: "asc" } });
  const no = new Map(upTo.map((r, i) => [r.id, i + 1]));
  return rows.map((r) => ({ ...r, no: no.get(r.id) ?? 0 }));
}

/** The estimate of a sale and the reason it differs; the reason is dropped when there is no estimate. */
const estimateFields = (l: { estimated: string; gapNote: string }, status: "PENDING" | "DONE") => ({
  estimatedAmount: l.estimated === "" ? null : l.estimated,
  gapNote: l.estimated === "" ? null : l.gapNote.trim() || null,
  status,
});

/**
 * Saves the sheet. Expense lines are matched by id so each keeps its Pending/Done state
 * (see lineDiff.ts); income lines are simply replaced. Every stored total is recomputed.
 */
async function applySave(tx: Prisma.TransactionClient, reportId: number, userId: number, b: SaveBody) {
  // Before any read: a withdrawal that commits during this save must be counted, not overwritten.
  await lockSheet(tx, reportId);
  const sheet = await tx.report.findUniqueOrThrow({ where: { id: reportId }, select: { reportDate: true, allowance: true, startingChoice: true, startingNote: true } });
  // A new day starts with no starting cash. The encoder chooses the previous sheet's cash or types a figure (first sheet: typed once).
  const starting = decideStarting(await previousSheet(tx, sheet.reportDate, reportId), b.startingChoice, new Prisma.Decimal(b.allowance));
  const opening = starting.amount;
  const startingNote = starting.choice === "MANUAL" ? b.startingNote.trim() || null : null;
  if (starting.choice !== sheet.startingChoice || startingNote !== sheet.startingNote) {
    await audit(tx, userId, "OPENING", reportId, startingAudit(sheet.allowance, starting, startingNote));
  }
  const dayOf = (d?: string) => (d ? toDate(d) : sheet.reportDate);
  const existing = await tx.expenseLine.findMany({ where: { reportId } });
  const plan = planExpenseSave(existing, b.expenses);
  // A Pending expense removed from the sheet takes its receipts with it (a wrong encode); the files are unlinked once the transaction commits.
  const staleFiles = await removeExpenseLines(tx, userId, reportId, existing.filter((l) => plan.deleteIds.includes(l.id)));
  // Park the survivors out of the way first: lineNo is unique per sheet, so renumbering
  // them one by one could otherwise collide with a line that has not moved yet.
  await tx.expenseLine.updateMany({ where: { reportId }, data: { lineNo: { increment: 100000 } } });
  for (const u of plan.updates) {
    await tx.expenseLine.update({
      where: { id: u.id },
      data: { lineNo: u.lineNo, name: u.line.name, category: u.line.category, receiptNo: u.line.receiptNo || null, lineDate: dayOf(u.line.date), amount: u.line.amount },
    });
  }
  if (plan.creates.length) {
    await tx.expenseLine.createMany({
      data: plan.creates.map((c) => ({
        reportId, lineNo: c.lineNo, name: c.line.name, category: c.line.category,
        receiptNo: c.line.receiptNo || null, lineDate: dayOf(c.line.date), amount: c.line.amount,
      })),
    });
  }

  // Sales lines are matched by id too, so each keeps its receipts. A line with receipts cannot be dropped.
  const existingIncomes = await tx.incomeLine.findMany({ where: { reportId }, select: { id: true, status: true, amount: true, estimatedAmount: true, settledAt: true, name: true, area: true, vehicle: true, paymentType: true, chequeInRemit: true, ref: true } });
  const storedIncome = new Map(existingIncomes.map((l) => [l.id, l]));
  /**
   * A sale with an estimate is PENDING (counting nothing) until Mark done, even if it was typed as a plain sale first.
   * Once marked Done it is frozen. Any sale without an estimate is Done at once.
   */
  const incomeStatus = (l: { id?: number; estimated: string; amount: string }): "PENDING" | "DONE" => {
    const stored = l.id !== undefined ? storedIncome.get(l.id) : undefined;
    const marked = stored?.status === "DONE" && stored.settledAt !== null;
    if (marked && (stored!.estimatedAmount === null
      ? l.estimated !== "" || !stored!.amount.equals(l.amount)
      : l.estimated === "" || !stored!.estimatedAmount.equals(l.estimated) || !stored!.amount.equals(l.amount))) {
      throw new LineError("A sale that was already marked Done can no longer be changed.");
    }
    return l.estimated === "" || marked ? "DONE" : "PENDING";
  };
  const incPlan = planIncomeSave(existingIncomes.map((l) => l.id), b.incomes);
  // Compared as stored: a pending sale counts 0 whatever was typed in the amount box.
  const diff = diffSave(
    { allowance: sheet.allowance, expenses: existing, incomes: existingIncomes.map((l) => ({ ...l, estimated: l.estimatedAmount })) },
    { ...b, allowance: opening, incomes: b.incomes.map((l) => ({ ...l, amount: incomeStatus(l) === "PENDING" ? "0" : l.amount })) },
  );
  // A sale removed together with its receipts (the wrong sale, or the wrong attachment): the encoder's choice is that the
  // receipts go with it. The rows are deleted inside this transaction and the files are unlinked once it has committed
  // (staleFiles). The audit log keeps what was removed: sale name, amount, and each file's name and checksum.
  if (incPlan.deleteIds.length) {
    const receipts = await tx.proofFile.findMany({ where: { incomeLineId: { in: incPlan.deleteIds } }, select: { id: true, incomeLineId: true, originalName: true, storedName: true, sha256: true } });
    if (receipts.length) {
      await tx.proofFile.deleteMany({ where: { id: { in: receipts.map((p) => p.id) } } });
      staleFiles.push(...receipts.map((p) => p.storedName));
      for (const line of existingIncomes.filter((l) => incPlan.deleteIds.includes(l.id))) {
        const own = receipts.filter((p) => p.incomeLineId === line.id);
        if (own.length) await audit(tx, userId, "RECEIPT", reportId, { kind: "sale", name: line.name, amount: line.amount.toFixed(2), removedSale: true, removed: own.length, files: own.slice(0, 10).map((p) => `${p.originalName} (sha256 ${p.sha256.slice(0, 12)})`) });
      }
    }
  }
  await tx.captureToken.deleteMany({ where: { incomeLineId: { in: incPlan.deleteIds } } });
  await tx.incomeLine.deleteMany({ where: { id: { in: incPlan.deleteIds } } });
  // Slips are checked first, then every slip on this sheet's sales is let go so a save can move one between lines.
  const slipIds = await resolveIncomeSlips(tx, b.incomes, existingIncomes.map((l) => l.id));
  await tx.incomeLine.updateMany({ where: { reportId }, data: { lineNo: { increment: 100000 }, slipId: null } });
  for (const u of incPlan.updates) {
    await tx.incomeLine.update({
      where: { id: u.id },
      data: { slipId: slipIds[u.lineNo - 1], lineNo: u.lineNo, name: u.line.name, area: u.line.area || null, vehicle: u.line.vehicle || null, paymentType: u.line.paymentType, chequeInRemit: u.line.paymentType === "CHEQUE" && u.line.chequeInRemit, ref: u.line.ref || null, lineDate: dayOf(u.line.date), amount: incomeStatus(u.line) === "PENDING" ? "0" : u.line.amount, ...estimateFields(u.line, incomeStatus(u.line)) },
    });
  }
  if (incPlan.creates.length) {
    await tx.incomeLine.createMany({
      data: incPlan.creates.map((c) => ({
        reportId, lineNo: c.lineNo, slipId: slipIds[c.lineNo - 1], name: c.line.name, area: c.line.area || null, vehicle: c.line.vehicle || null,
        paymentType: c.line.paymentType, chequeInRemit: c.line.paymentType === "CHEQUE" && c.line.chequeInRemit, ref: c.line.ref || null, lineDate: dayOf(c.line.date), amount: incomeStatus(c.line) === "PENDING" ? "0" : c.line.amount, ...estimateFields(c.line, incomeStatus(c.line)),
      })),
    });
  }

  // Deposits are the admin's records (with the time and who made them): a save never rewrites them, it only counts them.
  const deposits = await tx.cashInLine.findMany({ where: { reportId }, select: { amount: true } });

  // Sukli comes from the Done expense lines (frozen, so saving never changes it).
  const returned = await tx.expenseLine.findMany({ where: { reportId }, select: { returnedAmount: true } });
  // Only cash out of the drawer counts; a payout made another way must not lower Money Remit.
  const withdrawals = await tx.withdrawal.findMany({ where: { reportId, voidedAt: null, source: "DRAWER" }, select: { amount: true } });
  const t = computeReport({
    withdrawals,
    // What the sheet stores, never the browser's copy: it may be older than the previous sheet's cash.
    allowance: opening,
    incomes: b.incomes.filter((l) => incomeStatus(l) === "DONE").map((l) => ({ paymentType: l.paymentType, chequeInRemit: l.chequeInRemit, amount: l.amount })),
    expenses: b.expenses.map((l) => ({ amount: l.amount })),
    cashIns: deposits,
    returned: returned.map((l) => ({ amount: l.returnedAmount })),
  });

  // The status is re-checked here, inside the transaction: if the sheet was published (or approved) while this
  // save was in flight, nothing is written and the whole save rolls back.
  const saved = await tx.report.updateMany({
    where: { id: reportId, status: { in: ["DRAFT", "RETURNED"] } },
    data: {
      branch: b.branch || null, timeStart: b.timeStart || null, timeEnd: b.timeEnd || null,
      otApproved: b.otApproved, otApprovedBy: b.otApproved ? b.otApprovedBy || null : null,
      allowance: opening, startingChoice: starting.choice, startingNote, remarks: b.remarks || null,
      totalBenta: t.totalBenta, cashBenta: t.cashBenta, nonCashBenta: t.nonCashBenta,
      totalGastos: t.totalGastos, cashIn: t.cashIn, moneyRemit: t.moneyRemit,
      totalRemitted: t.totalRemitted,
    },
  });
  if (saved.count !== 1) throw new LineError("This sheet was just submitted or approved, so it can no longer be edited. Reload.");
  return { ...t, diff, staleFiles };
}

// ---- lists ---------------------------------------------------------------------------------

/** ?offset= and ?limit= for the numbered pager: limit is 1..100 (default 20). */
function pageParams(req: Request) {
  const n = (v: unknown, d: number) => (typeof v === "string" && /^\d+$/.test(v) ? Number(v) : d);
  return { skip: n(req.query.offset, 0), take: Math.min(100, Math.max(1, n(req.query.limit, 20))) };
}

// A sheet opened and left empty stays in the database (no hard deletes) but is not listed.
const untouchedDraft: Prisma.ReportWhereInput = {
  status: "DRAFT", expenses: { none: {} }, incomes: { none: {} },
  allowance: 0, remarks: null, branch: null, timeStart: null, timeEnd: null,
};

reportsRouter.get("/", wrap(async (req, res) => {
  const u = req.user!;
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const valid = ["DRAFT", "PUBLISHED", "APPROVED", "RETURNED"] as const;
  const filter = valid.find((s) => s === status);
  const text = (v: unknown) => (typeof v === "string" ? v : undefined);
  const narrowing = [sheetSearch(text(req.query.q)), dateRange(text(req.query.from), text(req.query.to))].filter((x): x is Prisma.ReportWhereInput => x !== null);
  const base: Prisma.ReportWhereInput =
    u.role === "ADMIN"
      ? { status: filter && filter !== "DRAFT" ? filter : { not: "DRAFT" } }
      : { preparedById: u.id, ...(filter ? { status: filter } : {}), NOT: untouchedDraft };
  const where: Prisma.ReportWhereInput = narrowing.length ? { AND: [base, ...narrowing] } : base;
  const { skip, take } = pageParams(req);
  const [rows, total, approved, returned] = await Promise.all([
    prisma.report.findMany({ where, include: summaryInclude, orderBy: { reportDate: "desc" }, skip, take }),
    prisma.report.count({ where }),
    // Over the whole filtered list, not just this page.
    prisma.report.aggregate({ where: { AND: [where, { status: "APPROVED" }] }, _sum: { moneyRemit: true } }),
    u.role === "ENCODER"
      ? prisma.report.findMany({ where: { preparedById: u.id, status: "RETURNED" }, select: { id: true, reportDate: true }, orderBy: { reportDate: "desc" }, take: 30 })
      : Promise.resolve([]),
  ]);
  res.json({
    reports: await numberedMany(rows.map(toSummary)),
    total,
    approvedRemit: (approved._sum.moneyRemit ?? new Prisma.Decimal(0)).toFixed(2),
    returned: returned.map((x) => ({ id: x.id, reportDate: x.reportDate.toISOString().slice(0, 10) })),
  });
}));

// ---- expenses still waiting for the person to remit --------------------------------------------

/** Every Pending expense across sheets, oldest first, so nothing sits unsettled out of sight. */
reportsRouter.get("/pending/expenses", wrap(async (req, res) => {
  const u = req.user!;
  const where: Prisma.ExpenseLineWhereInput = { status: "PENDING", report: u.role === "ADMIN" ? { status: { not: "DRAFT" } } : { preparedById: u.id } };
  const { skip, take } = pageParams(req);
  // Overdue = released before this day (the browser works out today minus the deadline). A line without its own date uses its sheet's.
  const cut = typeof req.query.overdueBefore === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.overdueBefore) && isRealDate(req.query.overdueBefore) ? new Date(`${req.query.overdueBefore}T00:00:00.000Z`) : null;
  const overdueWhere: Prisma.ExpenseLineWhereInput = cut
    ? { ...where, OR: [{ lineDate: { lt: cut } }, { lineDate: null, report: { ...(where.report as object), reportDate: { lt: cut } } }] }
    : { id: -1 };
  const [lines, total, sum, overdue] = await Promise.all([
    prisma.expenseLine.findMany({
      where,
      include: { report: { select: { id: true, reportDate: true, status: true } }, progressBy: { select: { name: true } }, proofs: { where: { removedAt: null }, select: { id: true } } },
      orderBy: [{ report: { reportDate: "asc" } }, { lineNo: "asc" }],
      skip, take,
    }),
    prisma.expenseLine.count({ where }),
    prisma.expenseLine.aggregate({ where, _sum: { amount: true } }),
    prisma.expenseLine.count({ where: overdueWhere }),
  ]);
  const sheetNos = await numberedMany(lines.map((l) => ({ id: l.report.id })));
  res.json({
    total,
    overdue,
    totalAmount: (sum._sum.amount ?? new Prisma.Decimal(0)).toFixed(2),
    lines: lines.map((l, i) => ({
      sheetNo: sheetNos[i].no,
      id: l.id, reportId: l.report.id, reportDate: l.report.reportDate.toISOString().slice(0, 10), date: (l.lineDate ?? l.report.reportDate).toISOString().slice(0, 10), reportStatus: l.report.status,
      lineNo: l.lineNo, name: l.name, category: l.category, receiptNo: l.receiptNo ?? "", amount: l.amount.toFixed(2),
      liquidated: l.liquidatedAmount.toFixed(2), returnedExcess: l.returnedExcess.toFixed(2), balance: balanceOf(l).toFixed(2),
      note: l.returnNote ?? "", remarks: l.liquidationRemarks ?? "", receipts: l.proofs.length, progressAt: l.progressAt?.toISOString() ?? null, progressBy: l.progressBy?.name ?? null,
    })),
  });
}));

/** Checked under the sheet lock: an approval may have landed after the sheet was loaded, and its totals must not move. */
async function refuseApproved(tx: Prisma.TransactionClient, id: number) {
  const { status } = await tx.report.findUniqueOrThrow({ where: { id }, select: { status: true } });
  if (status === "APPROVED") throw new LineError("Approved sheets are final. Reopen it first.");
}

/** What is still unaccounted for: given, less what was spent, less the excess handed back. */
const balanceOf = (l: { amount: Prisma.Decimal; liquidatedAmount: Prisma.Decimal; returnedExcess: Prisma.Decimal }) =>
  l.amount.minus(l.liquidatedAmount).minus(l.returnedExcess);

/**
 * An admin adds cash to a published sheet (a float or top-up, not a sale). The encoder cannot add cash in. The sheet is locked,
 * the line is appended, and Total Cash In and Money Remit are recomputed in the same transaction. Published only: the encoder is
 * not editing it, so a save cannot overwrite the new line.
 */
reportsRouter.post("/:id/cash-ins", requireRole("ADMIN"), guessLimit, wrap(async (req, res) => {
  const r = await loadVisible(req, res);
  if (!r) return;
  if (r.status !== "PUBLISHED" && r.status !== "APPROVED") return fail(res, 409, "A deposit can be added while the sheet is published, waiting for approval, or on the latest approved sheet.");
  const approvedProblem = await adjustProblem(prisma, r);
  if (approvedProblem) return fail(res, 409, approvedProblem);
  const body = cashInBody.safeParse(req.body);
  if (!body.success) return fail(res, 400, body.error.issues[0].message);
  if (!(await passcodeAccepted(res, body.data.passcode))) return;
  const add = new Prisma.Decimal(body.data.amount);
  const { requestKey } = body.data;
  try {
    await prisma.$transaction(async (tx) => {
      await lockSheet(tx, r.id);
      const sheet = await tx.report.findUniqueOrThrow({ where: { id: r.id }, select: { status: true, reportDate: true, receivedCash: true, allowance: true, cashBenta: true, cashIn: true, totalGastos: true, totalRemitted: true, totalWithdrawn: true } });
      if (sheet.status !== r.status) throw new LineError("The sheet changed. Reload.");
      const problem = await adjustProblem(tx, { id: r.id, status: sheet.status, reportDate: sheet.reportDate });
      if (problem) throw new LineError(problem);
      if (await alreadyRecorded(tx, req.user!.id, r.id, ["CASH_IN"], requestKey, add)) return;
      const last = await tx.cashInLine.aggregate({ where: { reportId: r.id }, _max: { lineNo: true } });
      await tx.cashInLine.create({ data: { reportId: r.id, lineNo: (last._max.lineNo ?? 0) + 1, source: body.data.name, note: body.data.note || null, amount: add, addedAt: new Date(), addedById: req.user!.id } });
      const cashIn = sheet.cashIn.plus(add);
      const moneyRemit = expectedRemit({ ...sheet, cashIn });
      const approved = sheet.status === "APPROVED";
      await tx.report.update({ where: { id: r.id }, data: { cashIn, moneyRemit, ...(approved && sheet.receivedCash ? { receivedCash: sheet.receivedCash.plus(add) } : {}) } });
      await audit(tx, req.user!.id, "CASH_IN", r.id, { name: body.data.name, note: body.data.note, amount: add.toFixed(2), moneyRemitAfter: moneyRemit.toFixed(2), ...(requestKey ? { requestKey } : {}), ...(approved ? { afterApproval: true } : {}) });
    });
    res.status(201).json({ ok: true });
  } catch (e) {
    if (e instanceof LineError) return fail(res, e.status, e.message);
    throw e;
  }
}));

/**
 * A sale sent out with an estimate is checked here: the money that came back is recorded (a short or over amount needs a
 * reason) and only now counts in Total Benta, Cash Benta and Money Remit, in the same transaction under a sheet lock.
 */
reportsRouter.post("/:id/incomes/:lineId/done", requireRole("ENCODER"), wrap(async (req, res) => {
  const r = await loadVisible(req, res);
  if (!r) return;
  if (r.status === "APPROVED") return fail(res, 409, "Approved sheets are final. Reopen it first.");
  const lineId = Number(req.params.lineId);
  if (!Number.isInteger(lineId) || lineId < 1) return fail(res, 400, "Bad sales line id.");
  const body = incomeDoneBody.safeParse(req.body);
  if (!body.success) return fail(res, 400, body.error.issues[0].message);
  const got = new Prisma.Decimal(body.data.amount);
  try {
    const line = await prisma.$transaction(async (tx) => {
      await lockSheet(tx, r.id);
      await refuseApproved(tx, r.id);
      const cur = await tx.incomeLine.findFirst({ where: { id: lineId, reportId: r.id } });
      if (!cur) throw new LineError("Sales line not found on this sheet.", 409);
      if (cur.estimatedAmount === null) {
        // No estimate: the amount already counts, so Mark done only confirms it and freezes the line. The totals do not move.
        if (cur.status !== "DONE" || cur.settledAt !== null) throw new LineError("This sale is not waiting to be marked done.");
        if (!cur.amount.equals(got)) throw new LineError("The amount on the sheet is different. Save the sheet with the right amount first.", 400);
        const confirmed = await tx.incomeLine.update({
          where: { id: cur.id },
          data: { settledAt: new Date(), settledById: req.user!.id },
          include: { proofs: livePhotos, slip: true },
        });
        await audit(tx, req.user!.id, "INCOME_DONE", r.id, { lineNo: cur.lineNo, name: cur.name, estimated: null, amount: got.toFixed(2), gap: "0.00", note: null });
        return confirmed;
      }
      if (cur.status !== "PENDING") throw new LineError("This sale is not waiting for its money.");
      const gap = got.minus(cur.estimatedAmount);
      if (!gap.isZero() && body.data.note.trim().length < 3) throw new LineError(`The money is ${gap.isNegative() ? "short" : "over"} by ₱ ${gap.abs().toFixed(2)}. Say why.`, 400);
      const sheet = await tx.report.findUniqueOrThrow({ where: { id: r.id }, select: { allowance: true, cashBenta: true, totalBenta: true, nonCashBenta: true, cashIn: true, totalGastos: true, totalRemitted: true, totalWithdrawn: true } });
      const cash = countsAsCash(cur);
      const cashBenta = cash ? sheet.cashBenta.plus(got) : sheet.cashBenta;
      await tx.report.update({
        where: { id: r.id },
        data: { totalBenta: sheet.totalBenta.plus(got), cashBenta, nonCashBenta: cash ? sheet.nonCashBenta : sheet.nonCashBenta.plus(got), moneyRemit: expectedRemit({ ...sheet, cashBenta }) },
      });
      const done = await tx.incomeLine.update({
        where: { id: cur.id },
        data: { status: "DONE", amount: got, gapNote: gap.isZero() ? null : body.data.note.trim(), settledAt: new Date(), settledById: req.user!.id },
        include: { proofs: livePhotos, slip: true },
      });
      await audit(tx, req.user!.id, "INCOME_DONE", r.id, { lineNo: cur.lineNo, name: cur.name, estimated: cur.estimatedAmount.toFixed(2), amount: got.toFixed(2), gap: gap.toFixed(2), note: gap.isZero() ? null : body.data.note.trim() });
      return done;
    });
    res.json({ line: incomeDto(line, r.reportDate) });
  } catch (e) {
    if (e instanceof LineError) return fail(res, e.status, e.message);
    throw e;
  }
}));

/** Saves how much of a Pending expense is accounted for so far (spent and excess handed back), so the list shows what is still unbalanced. */
reportsRouter.post("/:id/expenses/:lineId/liquidated", requireRole("ENCODER"), wrap(async (req, res) => {
  const r = await loadVisible(req, res);
  if (!r) return;
  const lineId = Number(req.params.lineId);
  if (!r.expenses.some((l) => l.id === lineId)) return fail(res, 404, "Expense line not found on this sheet.");
  const body = liquidateBody.safeParse(req.body);
  if (!body.success) return fail(res, 400, body.error.issues[0].message);
  const spent = new Prisma.Decimal(body.data.amount);
  try {
    const saved = await prisma.$transaction(async (tx) => {
      // Checked against the line as it is now: a save may have changed its amount since the page loaded.
      await lockSheet(tx, r.id);
      const line = await tx.expenseLine.findFirst({ where: { id: lineId, reportId: r.id } });
      if (!line) throw new LineError("This line was just removed from the sheet. Reload.");
      if (line.status !== "PENDING") throw new LineError("This line is already marked Done.");
      // The sukli is worked out when the line is marked Done, so progress only keeps any excess already recorded.
      const returnedExcess = body.data.returned === undefined ? line.returnedExcess : new Prisma.Decimal(body.data.returned);
      if (spent.plus(returnedExcess).gt(line.amount)) throw new LineError(`Spent plus returned cannot be more than the ${line.amount.toFixed(2)} given.`, 400);
      const balance = balanceOf({ amount: line.amount, liquidatedAmount: spent, returnedExcess }).toFixed(2);
      await tx.expenseLine.update({ where: { id: line.id }, data: { liquidatedAmount: spent, returnedExcess, returnNote: body.data.note || null, liquidationRemarks: body.data.remarks || null, progressAt: new Date(), progressById: req.user!.id } });
      const figures = { liquidated: spent.toFixed(2), returnedExcess: returnedExcess.toFixed(2), balance };
      await audit(tx, req.user!.id, "LIQUIDATE", r.id, { lineNo: line.lineNo, name: line.name, amount: line.amount.toFixed(2), note: body.data.note, ...figures });
      return figures;
    });
    res.json(saved);
  } catch (e) {
    if (e instanceof LineError) return fail(res, e.status, e.message);
    throw e;
  }
}));

/**
 * Marks one expense Done (the person has remitted) or back to Pending. Deliberately separate
 * from saving: the remittance usually arrives after the sheet is published or approved, and it
 * must not require editing the sheet. It only flips the status, and every flip is logged.
 */
reportsRouter.post("/:id/expenses/:lineId/settle", requireRole("ENCODER"), proofUpload, wrap(async (req, res) => {
  // multer fills req.files with an array for .array(); anything else is treated as no files rather than trusted.
  const files: Express.Multer.File[] = Array.isArray(req.files) ? req.files : [];
  const r = await loadVisible(req, res);
  if (!r) return;
  const lineId = Number(req.params.lineId);
  if (!Number.isInteger(lineId) || lineId < 1) return fail(res, 400, "Bad expense line id.");
  const line = r.expenses.find((l) => l.id === lineId);
  if (!line) return fail(res, 404, "Expense line not found on this sheet.");
  const body = settleBody.safeParse(req.body);
  if (!body.success) return fail(res, 400, body.error.issues[0].message);
  const { done, reason, returned, note } = body.data;
  const overspent = new Prisma.Decimal(body.data.overspent);
  // Parked: nothing new can be marked Done. Putting an old Done line back to Pending stays possible so none is stranded.
  if (done && !config.enableSettle) return fail(res, 403, "Marking an expense Done is switched off. Record the remit as a line in Pumasok na Pera.");
  if (done && new Prisma.Decimal(returned).gt(line.amount)) return fail(res, 400, `The returned sukli cannot be more than the ${line.amount.toFixed(2)} given.`);
  const overspendIssue = done ? overspendProblem(returned, overspent, body.data.remarks) : null;
  if (overspendIssue) return fail(res, 400, overspendIssue);
  if ((line.status === "DONE") === done) return fail(res, 409, done ? "This line is already marked Done." : "This line is already Pending.");
  if (!done && reason.length < 3) return fail(res, 400, "Please give a reason for putting it back to Pending.");
  if (!done && files.length) return fail(res, 400, "Receipts can only be attached when marking an expense done.");

  // Marking Done needs the cash advance slip the money was released against and at least one receipt.
  let slipId: number | null = null;
  const kinds: ProofKind[] = [];
  if (done) {
    slipId = parseSlipNumber(body.data.slip);
    if (slipId === null) return fail(res, 400, "Enter the number printed on the cash advance slip, for example SL-000123.");
    const slip = await prisma.slip.findUnique({ where: { id: slipId }, include: { expense: { select: { id: true } }, batch: { select: { kind: true } } } });
    if (!slip) return fail(res, 400, `Slip ${formatSlip(slipId)} does not exist.`);
    if (slip.batch.kind !== "CASH_ADVANCE") return fail(res, 400, `Slip ${formatSlip(slipId, "PUMASOK")} is a Pumasok na Pera slip. Use a cash advance slip (SL-).`);
    if (slip.expense) return fail(res, 409, `Slip ${formatSlip(slipId)} was already used for another expense.`);
    for (const f of files) {
      const k = await sniffUpload(f);
      if (!k) return fail(res, 400, `"${displayName(f.originalname)}" is not a photo or PDF. Attach a JPG, PNG, WebP or PDF.`);
      kinds.push(k);
    }
    if (line.proofs.length + files.length < 1) return fail(res, 400, "Attach a photo or PDF of the receipt (where the money was spent).");
  }

  // Files are written first and removed again if the database step fails, so a failed save leaves nothing behind.
  const written: string[] = [];
  try {
    const stored: { storedName: string; sha256: string; file: Express.Multer.File; kind: ProofKind; size: number }[] = [];
    for (const [i, file] of files.entries()) {
      const prep = await optimizeProof(await readUpload(file), kinds[i]);
      if (!prep) throw new BadImage(displayName(file.originalname));
      const w = await writeProof(prep.buf, prep.kind);
      written.push(w.storedName);
      stored.push({ ...w, file, kind: prep.kind, size: prep.buf.length });
    }
    const updated = await prisma.$transaction(async (tx) => {
      await lockSheet(tx, r.id);
      // The line as it is now: a save or a removed receipt may have landed while the files were uploading.
      const cur = await tx.expenseLine.findFirst({ where: { id: line.id, reportId: r.id }, include: { proofs: livePhotos } });
      if (!cur) throw new LineError("This line was just removed from the sheet. Reload.");
      if (done && new Prisma.Decimal(returned).gt(cur.amount)) throw new LineError(`The returned sukli cannot be more than the ${cur.amount.toFixed(2)} given.`, 400);
      if (done && cur.proofs.length + stored.length < 1) throw new LineError("Attach a photo or PDF of the receipt (where the money was spent).", 400);
      if (!done && (await tx.withdrawal.count({ where: { expenseLineId: line.id, voidedAt: null } })) > 0) throw new LineError("Cash was already paid back for this expense. Cancel that withdrawal first.");
      // The status in the filter means a double click (or two tabs) can only settle it once.
      const n = await tx.expenseLine.updateMany({
        where: { id: line.id, status: line.status },
        data: done
          ? { status: "DONE", settledAt: new Date(), settledById: req.user!.id, returnedAmount: returned, liquidatedAmount: cur.amount.minus(returned).plus(overspent), owedAmount: overspent, returnedExcess: returned, returnNote: note || null, liquidationRemarks: body.data.remarks || null, slipId }
          : { status: "PENDING", settledAt: null, settledById: null, returnedAmount: 0, liquidatedAmount: 0, owedAmount: 0, returnedExcess: 0, returnNote: null, liquidationRemarks: null, progressAt: null, progressById: null, slipId: null },
      });
      if (n.count !== 1) throw new LineError("Someone else just changed this line. Reload.");
      for (const p of stored) {
        await tx.proofFile.create({
          data: {
            expenseLineId: line.id, originalName: displayName(p.file.originalname), storedName: p.storedName,
            mime: p.kind.mime, size: p.size, sha256: p.sha256, uploadedById: req.user!.id,
          },
        });
      }
      await audit(tx, req.user!.id, done ? "SETTLE" : "UNSETTLE", r.id, {
        lineNo: cur.lineNo, name: cur.name, amount: cur.amount.toFixed(2),
        ...(done
          ? { returned: new Prisma.Decimal(returned).toFixed(2), ...(overspent.gt(0) ? { overspent: overspent.toFixed(2) } : {}), note, slip: formatSlip(slipId!), receipts: cur.proofs.length + stored.length }
          : { reason, slipReleased: cur.slipId ? formatSlip(cur.slipId) : null }),
      });
      // Sukli is part of the expected Money Remit, so the sheet's stored figures follow it.
      const sukli = (await tx.expenseLine.aggregate({ where: { reportId: r.id }, _sum: { returnedAmount: true } }))._sum.returnedAmount ?? new Prisma.Decimal(0);
      // Read the sheet's own figures now, not the copy loaded before the transaction: a save may have landed in between.
      const live = await tx.report.findUniqueOrThrow({ where: { id: r.id }, select: { allowance: true, cashBenta: true, cashIn: true, totalGastos: true, totalWithdrawn: true } });
      await tx.report.update({
        where: { id: r.id },
        data: { totalRemitted: sukli, moneyRemit: expectedRemit({ ...live, totalRemitted: sukli }) },
      });
      return tx.expenseLine.findUniqueOrThrow({
        where: { id: line.id },
        include: { settledBy: { select: { id: true, name: true } }, slip: true, proofs: livePhotos },
      });
    });
    res.json({ line: expenseDto(updated, r.reportDate) });
  } catch (e) {
    await removeFiles(written);
    if (e instanceof BadImage) return fail(res, 400, e.message);
    if (e instanceof LineError) return fail(res, e.status, e.message);
    // The slip is unique per expense: if two people claim it at the same moment, the second one lands here.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return fail(res, 409, "That slip was just used for another expense. Choose a different slip.");
    throw e;
  }
}));

// ---- encoder: open today's (or any day's) sheet ----------------------------------------------

reportsRouter.post("/", requireRole("ENCODER"), wrap(async (req, res) => {
  const body = createBody.safeParse(req.body);
  if (!body.success) return fail(res, 400, body.error.issues[0].message);
  const date = toDate(body.data.date);
  if (Number.isNaN(date.getTime())) return fail(res, 400, "Invalid date.");
  const u = req.user!;

  const existing = await prisma.report.findUnique({ where: { reportDate: date }, include: reportInclude });
  if (existing) {
    if (existing.preparedById !== u.id) return fail(res, 409, `${existing.preparedBy.name} already opened the sheet for this date.`);
    const fresh = (existing.status === "DRAFT" || existing.status === "RETURNED") && (await syncOpening(existing.id, u.id)) ? (await load(existing.id)) ?? existing : existing;
    return void res.json({ report: await numbered(toDto(fresh)), created: false });
  }
  try {
    const id = await prisma.$transaction(async (tx) => {
      const r = await tx.report.create({ data: { reportDate: date, preparedById: u.id } });
      await audit(tx, u.id, "CREATE", r.id, { date: body.data.date });
      return r.id;
    });
    res.status(201).json({ report: await numbered(toDto((await load(id))!)), created: true });
  } catch (e) {
    // Two requests raced for the same date: the unique index decided; report it plainly.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return fail(res, 409, "A sheet for this date was just created. Reload.");
    throw e;
  }
}));

reportsRouter.get("/:id", wrap(async (req, res) => {
  const r = await loadVisible(req, res);
  if (r) res.json({ report: await numbered(toDto(r)) });
}));

/**
 * The one hard delete of a sheet: the encoder's own DRAFT with nothing on it (no expenses, sales, deposits or
 * withdrawals), e.g. opened on the wrong date. The audit row stays.
 */
reportsRouter.delete("/:id", requireRole("ENCODER"), wrap(async (req, res) => {
  const r = await loadVisible(req, res);
  if (!r) return;
  if (r.status !== "DRAFT") return fail(res, 409, "Only a draft sheet can be removed.");
  const withExpenses = req.query.expenses === "1";
  let staleFiles: string[] = [];
  try {
    await prisma.$transaction(async (tx) => {
      await lockSheet(tx, r.id);
      if ((await tx.report.count({ where: { id: r.id, status: "DRAFT" } })) !== 1) throw new LineError("This sheet was just submitted or removed. Reload.");
      let dropped = 0;
      if (withExpenses) {
        // The encoder confirmed: expenses (even Done ones) go with the draft, freeing their slips; receipts are deleted like for a removed line.
        const lines = await tx.expenseLine.findMany({ where: { reportId: r.id }, select: { id: true, name: true, amount: true } });
        staleFiles = await removeExpenseLines(tx, req.user!.id, r.id, lines);
        dropped = lines.length;
      }
      const [expenses, incomes, deposits, withdrawals] = await Promise.all([
        tx.expenseLine.count({ where: { reportId: r.id } }), tx.incomeLine.count({ where: { reportId: r.id } }),
        tx.cashInLine.count({ where: { reportId: r.id } }), tx.withdrawal.count({ where: { reportId: r.id } }),
      ]);
      if (expenses + incomes + deposits + withdrawals > 0) throw new NotEmpty();
      await audit(tx, req.user!.id, "DELETE_EMPTY", r.id, { date: r.reportDate.toISOString().slice(0, 10), ...(dropped ? { removedExpenses: dropped } : {}) });
      await tx.report.delete({ where: { id: r.id } });
    });
  } catch (e) {
    // P2003: a line was added at the same moment, so the foreign key refused the delete.
    if (e instanceof LineError) return fail(res, e.status, e.message);
    if (e instanceof NotEmpty || (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003")) return fail(res, 409, "This sheet has entries on it, so it cannot be removed.");
    throw e;
  }
  await removeFiles(staleFiles);
  res.json({ ok: true });
}));

class NotEmpty extends Error {}

// ---- encoder: save / publish ------------------------------------------------------------------

reportsRouter.put("/:id", requireRole("ENCODER"), wrap(async (req, res) => {
  const r = await loadVisible(req, res);
  if (!r || denied(res, canEdit(r.status))) return;
  const body = saveBody.safeParse(req.body);
  if (!body.success) return fail(res, 400, body.error.issues[0].message);
  const b = dropBlankLines(body.data);
  try {
    let staleFiles: string[] = [];
    await prisma.$transaction(async (tx) => {
      const { diff, staleFiles: gone, ...t } = await applySave(tx, r.id, req.user!.id, b);
      staleFiles = gone;
      await audit(tx, req.user!.id, "SAVE", r.id, {
        expenses: b.expenses.length, incomes: b.incomes.length,
        moneyRemit: t.moneyRemit.toFixed(2), sukli: t.totalRemitted.toFixed(2), ...diff,
      });
    });
    await removeFiles(staleFiles); // only after the commit: a failed save must not lose any file
  } catch (e) {
    if (e instanceof LineError) return fail(res, e.status, e.message);
    // The slip is unique per sale: if another sheet claims it at the same moment, the second save lands here.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return fail(res, 409, "A slip you typed was just used on another sale. Choose a different slip.");
    throw e;
  }
  res.json({ report: await numbered(toDto((await load(r.id))!)) });
}));

/** Thrown inside the publish transaction so the status change rolls back when the sheet is incomplete. */
class NotReady extends Error {
  constructor(public problems: string[]) { super("not ready"); }
}

reportsRouter.post("/:id/publish", requireRole("ENCODER"), wrap(async (req, res) => {
  const r = await loadVisible(req, res);
  if (!r || denied(res, canPublish(r.status))) return;
  try {
    await prisma.$transaction(async (tx) => {
      // Taking the row first (status in the filter) makes a concurrent save wait, and then fail its own status
      // check, so what is validated and snapshotted below is exactly what gets published.
      const n = await tx.report.updateMany({ where: { id: r.id, status: { in: ["DRAFT", "RETURNED"] } }, data: { status: "PUBLISHED", publishedAt: new Date(), returnReason: null } });
      if (n.count !== 1) throw new LineError("This sheet was already submitted. Reload.");
      // Yesterday may have been approved after this sheet was last saved, so take the starting cash again.
      const live = await tx.report.findUniqueOrThrow({ where: { id: r.id }, select: { id: true, reportDate: true, allowance: true, startingChoice: true, startingNote: true, cashBenta: true, cashIn: true, totalGastos: true, totalRemitted: true, totalWithdrawn: true } });
      const starting = await startingFor(tx, live);
      if (starting.mode === "CHOOSE") throw new NotReady(["Choose the starting cash: use the previous sheet's Money Remit, or type your own."]);
      if (starting.mode === "MANUAL" && (live.startingNote ?? "").length < 3) throw new NotReady(["Say why the starting cash is different from the previous sheet."]);
      const opening = starting.amount;
      await tx.report.update({ where: { id: r.id }, data: { allowance: opening, moneyRemit: expectedRemit({ ...live, allowance: opening }) } });
      // Validate what is stored (not what the browser thinks it saved).
      const stored = toDto((await tx.report.findUniqueOrThrow({ where: { id: r.id }, include: reportInclude })));
      const waiting = stored.incomes.filter((l) => l.status === "PENDING").map((l) => l.id);
      const problems = publishProblems(saveBody.parse(stored), waiting);
      if (problems.length) throw new NotReady(problems);
      // The snapshot is the evidence of exactly what the admin was shown.
      await audit(tx, req.user!.id, "PUBLISH", r.id, { totals: stored.totals, expenses: stored.expenses, incomes: stored.incomes });
    });
  } catch (e) {
    if (e instanceof NotReady) return fail(res, 422, "This sheet is not ready to submit.", { problems: e.problems });
    if (e instanceof LineError) return fail(res, e.status, e.message);
    throw e;
  }
  const published = await numbered(toDto((await load(r.id))!));
  notifySheetSubmitted({
    id: published.id, no: published.no, date: published.reportDate, preparedBy: published.preparedBy.name,
    submittedAt: published.publishedAt ? new Date(published.publishedAt) : null,
    totalBenta: published.totals.totalBenta, totalGastos: published.totals.totalGastos, moneyRemit: published.totals.moneyRemit,
  });
  res.json({ report: published });
}));

// ---- admin: approve / return / reopen -----------------------------------------------------------

reportsRouter.post("/:id/approve", requireRole("ADMIN"), wrap(async (req, res) => {
  const r = await loadVisible(req, res);
  if (!r || denied(res, canApprove(r.status, req.user!.id, r.preparedById))) return;
  const body = approveBody.safeParse(req.body ?? {});
  if (!body.success) return fail(res, 400, body.error.issues[0].message);
  try {
    await prisma.$transaction(async (tx) => {
      // The figures are read under the lock: a withdrawal or deposit made while the admin looked at the sheet is counted.
      await lockSheet(tx, r.id);
      const live = await tx.report.findUniqueOrThrow({ where: { id: r.id }, select: { status: true, moneyRemit: true, totalRemitted: true } });
      if (live.status !== "PUBLISHED") throw new LineError("Someone else just handled this sheet. Reload.");
      const received = body.data.received === undefined ? live.moneyRemit : new Prisma.Decimal(body.data.received);
      const pending = (await tx.expenseLine.aggregate({ where: { reportId: r.id, status: "PENDING" }, _sum: { amount: true } }))._sum.amount ?? new Prisma.Decimal(0);
      // The status in the filter still means that if two admins click at once, only one wins.
      const n = await tx.report.updateMany({
        where: { id: r.id, status: "PUBLISHED" },
        data: { status: "APPROVED", approvedById: req.user!.id, approvedAt: new Date(), receivedCash: received },
      });
      if (n.count !== 1) throw new LineError("Someone else just handled this sheet. Reload.");
      await audit(tx, req.user!.id, "APPROVE", r.id, {
        moneyRemit: live.moneyRemit.toFixed(2), sukli: live.totalRemitted.toFixed(2),
        received: received.toFixed(2), variance: received.minus(live.moneyRemit).toFixed(2), note: varianceNote(live.moneyRemit, received, pending),
      });
    });
  } catch (e) {
    if (e instanceof LineError) return fail(res, e.status, e.message);
    throw e;
  }
  res.json({ report: await numbered(toDto((await load(r.id))!)) });
}));

async function sendBack(req: Request, res: Response, action: "RETURN" | "REOPEN", check: (s: NonNullable<Awaited<ReturnType<typeof load>>>) => Check, from: "PUBLISHED" | "APPROVED") {
  const r = await loadVisible(req, res);
  if (!r || denied(res, check(r))) return;
  const body = reasonBody.safeParse(req.body);
  if (!body.success) return fail(res, 400, body.error.issues[0].message);
  try {
    await prisma.$transaction(async (tx) => {
      const n = await tx.report.updateMany({
        where: { id: r.id, status: from },
        data: {
          status: "RETURNED", returnedById: req.user!.id, returnedAt: new Date(), returnReason: body.data.reason,
          approvedById: null, approvedAt: null, receivedCash: null,
        },
      });
      if (n.count !== 1) throw new LineError("Someone else just handled this sheet. Reload.");
      await audit(tx, req.user!.id, action, r.id, { reason: body.data.reason, from });
    });
  } catch (e) {
    if (e instanceof LineError) return fail(res, e.status, e.message);
    throw e;
  }
  res.json({ report: await numbered(toDto((await load(r.id))!)) });
}

reportsRouter.post("/:id/return", requireRole("ADMIN"), wrap((req, res) => sendBack(req, res, "RETURN", (r) => canReturn(r.status), "PUBLISHED")));
reportsRouter.post("/:id/reopen", requireRole("ADMIN"), wrap((req, res) => sendBack(req, res, "REOPEN", (r) => canReopen(r.status), "APPROVED")));

// ---- history ------------------------------------------------------------------------------------

reportsRouter.get("/:id/audit", wrap(async (req, res) => {
  const r = await loadVisible(req, res);
  if (!r) return;
  const rows = await prisma.auditLog.findMany({
    where: { entity: "Report", entityId: r.id },
    orderBy: { id: "asc" },
    include: { user: { select: { name: true } } },
  });
  res.json({
    events: rows.map((e) => ({
      id: e.id, action: e.action, by: e.user.name, at: e.createdAt.toISOString(),
      // PUBLISH snapshots are large; the history list only needs the headline.
      detail: e.action === "PUBLISH" ? { totals: (JSON.parse(e.detail ?? "{}") as { totals?: unknown }).totals } : e.detail ? JSON.parse(e.detail) : null,
    })),
  });
}));
