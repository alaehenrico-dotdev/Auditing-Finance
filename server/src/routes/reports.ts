import { Prisma } from "@prisma/client";
import { Router, type Request, type Response } from "express";
import { prisma } from "../db.js";
import { audit } from "../lib/audit.js";
import { computeReport } from "../lib/reportMath.js";
import { expenseDto, incomeDto, reportInclude, toDto, toSummary } from "../lib/reportDto.js";
import { LineError, planExpenseSave, planIncomeSave } from "../lib/lineDiff.js";
import { displayName, sniffProof, type ProofKind } from "../lib/proofFile.js";
import { removeFiles, writeProof } from "../lib/proofStore.js";
import { formatSlip, parseSlipNumber } from "../lib/slipNumber.js";
import { createBody, dropBlankLines, publishProblems, reasonBody, saveBody, settleBody, type SaveBody } from "../lib/schemas.js";
import { canApprove, canEdit, canPublish, canReopen, canReturn, type Check } from "../lib/workflow.js";
import { requireAuth, requireRole, wrap } from "../middleware/auth.js";
import { requirePasswordChanged } from "../middleware/passwordGate.js";
import { proofUpload } from "../middleware/upload.js";
import { config } from "../config.js";

export const reportsRouter = Router();
reportsRouter.use(requireAuth, requirePasswordChanged);

const toDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
const fail = (res: Response, status: number, error: string, extra?: object) => void res.status(status).json({ error, ...extra });
const denied = (res: Response, c: Check) => (c.ok ? false : (fail(res, 409, c.reason), true));

/** Sheet number as people read it: the Nth sheet made. Database ids skip numbers (test or failed inserts), so they are never shown. */
async function numbered<T extends { id: number }>(d: T): Promise<T & { no: number }> {
  return { ...d, no: await prisma.report.count({ where: { id: { lte: d.id } } }) };
}

/** The same numbers for a whole page of rows in one query (instead of one count per row). */
async function numberedMany<T extends { id: number }>(rows: T[]): Promise<(T & { no: number })[]> {
  if (!rows.length) return [];
  const upTo = await prisma.report.findMany({ where: { id: { lte: Math.max(...rows.map((r) => r.id)) } }, select: { id: true }, orderBy: { id: "asc" } });
  const no = new Map(upTo.map((r, i) => [r.id, i + 1]));
  return rows.map((r) => ({ ...r, no: no.get(r.id) ?? 0 }));
}

async function load(id: number) {
  return prisma.report.findUnique({ where: { id }, include: reportInclude });
}

/** Loads the report named in the URL and applies who-can-see-what; sends the error itself if not allowed. */
async function loadVisible(req: Request, res: Response) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return void fail(res, 400, "Bad report id.");
  const r = await load(id);
  const u = req.user!;
  // Admins never see drafts: a sheet is not the admin's business until it is published.
  const visible = r && (u.role === "ADMIN" ? r.status !== "DRAFT" : r.preparedById === u.id);
  if (!r || !visible) return void fail(res, 404, "Report not found.");
  return r;
}

/**
 * Saves the sheet. Expense lines are matched by id so each keeps its Pending/Done state
 * (see lineDiff.ts); income lines are simply replaced. Every stored total is recomputed.
 */
async function applySave(tx: Prisma.TransactionClient, reportId: number, b: SaveBody) {
  const sheet = await tx.report.findUniqueOrThrow({ where: { id: reportId }, select: { reportDate: true } });
  const dayOf = (d?: string) => (d ? toDate(d) : sheet.reportDate);
  const existing = await tx.expenseLine.findMany({ where: { reportId } });
  const plan = planExpenseSave(existing, b.expenses);
  if (plan.deleteIds.length && (await tx.proofFile.count({ where: { expenseLineId: { in: plan.deleteIds } } })) > 0) {
    throw new LineError("A line with attached receipts cannot be removed.");
  }
  await tx.expenseLine.deleteMany({ where: { id: { in: plan.deleteIds } } });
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
  const existingIncomes = await tx.incomeLine.findMany({ where: { reportId }, select: { id: true } });
  const incPlan = planIncomeSave(existingIncomes.map((l) => l.id), b.incomes);
  if (incPlan.deleteIds.length && (await tx.proofFile.count({ where: { incomeLineId: { in: incPlan.deleteIds } } })) > 0) {
    throw new LineError("A sales line with attached receipts cannot be removed.");
  }
  await tx.incomeLine.deleteMany({ where: { id: { in: incPlan.deleteIds } } });
  await tx.incomeLine.updateMany({ where: { reportId }, data: { lineNo: { increment: 100000 } } });
  for (const u of incPlan.updates) {
    await tx.incomeLine.update({
      where: { id: u.id },
      data: { lineNo: u.lineNo, name: u.line.name, area: u.line.area || null, vehicle: u.line.vehicle || null, paymentType: u.line.paymentType, ref: u.line.ref || null, lineDate: dayOf(u.line.date), amount: u.line.amount },
    });
  }
  if (incPlan.creates.length) {
    await tx.incomeLine.createMany({
      data: incPlan.creates.map((c) => ({
        reportId, lineNo: c.lineNo, name: c.line.name, area: c.line.area || null, vehicle: c.line.vehicle || null,
        paymentType: c.line.paymentType, ref: c.line.ref || null, lineDate: dayOf(c.line.date), amount: c.line.amount,
      })),
    });
  }

  // Sukli comes from the Done expense lines (frozen, so saving never changes it).
  const returned = await tx.expenseLine.findMany({ where: { reportId }, select: { returnedAmount: true } });
  const t = computeReport({
    allowance: b.allowance,
    incomes: b.incomes.map((l) => ({ paymentType: l.paymentType, amount: l.amount })),
    expenses: b.expenses.map((l) => ({ amount: l.amount })),
    returned: returned.map((l) => ({ amount: l.returnedAmount })),
  });

  // The status is re-checked here, inside the transaction: if the sheet was published (or approved) while this
  // save was in flight, nothing is written and the whole save rolls back.
  const saved = await tx.report.updateMany({
    where: { id: reportId, status: { in: ["DRAFT", "RETURNED"] } },
    data: {
      branch: b.branch || null, timeStart: b.timeStart || null, timeEnd: b.timeEnd || null,
      otApproved: b.otApproved, otApprovedBy: b.otApproved ? b.otApprovedBy || null : null,
      allowance: b.allowance, remarks: b.remarks || null,
      totalBenta: t.totalBenta, cashBenta: t.cashBenta, nonCashBenta: t.nonCashBenta,
      totalGastos: t.totalGastos, moneyRemit: t.moneyRemit,
      totalRemitted: t.totalRemitted,
    },
  });
  if (saved.count !== 1) throw new LineError("This sheet was just published or approved, so it can no longer be edited. Reload.");
  return t;
}

// ---- lists ---------------------------------------------------------------------------------

/** ?offset= and ?limit= for the numbered pager: limit is 1..100 (default 20). */
function pageParams(req: Request) {
  const n = (v: unknown, d: number) => (typeof v === "string" && /^\d+$/.test(v) ? Number(v) : d);
  return { skip: n(req.query.offset, 0), take: Math.min(100, Math.max(1, n(req.query.limit, 20))) };
}

reportsRouter.get("/", wrap(async (req, res) => {
  const u = req.user!;
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const valid = ["DRAFT", "PUBLISHED", "APPROVED", "RETURNED"] as const;
  const filter = valid.find((s) => s === status);
  const where: Prisma.ReportWhereInput =
    u.role === "ADMIN"
      ? { status: filter && filter !== "DRAFT" ? filter : { not: "DRAFT" } }
      : { preparedById: u.id, ...(filter ? { status: filter } : {}) };
  const { skip, take } = pageParams(req);
  const [rows, total, approved, returned] = await Promise.all([
    prisma.report.findMany({ where, include: reportInclude, orderBy: { reportDate: "desc" }, skip, take }),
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
  const [lines, total, sum] = await Promise.all([
    prisma.expenseLine.findMany({
      where,
      include: { report: { select: { id: true, reportDate: true, status: true } } },
      orderBy: [{ report: { reportDate: "asc" } }, { lineNo: "asc" }],
      skip, take,
    }),
    prisma.expenseLine.count({ where }),
    prisma.expenseLine.aggregate({ where, _sum: { amount: true } }),
  ]);
  res.json({
    total,
    totalAmount: (sum._sum.amount ?? new Prisma.Decimal(0)).toFixed(2),
    lines: lines.map((l) => ({
      id: l.id, reportId: l.report.id, reportDate: l.report.reportDate.toISOString().slice(0, 10), reportStatus: l.report.status,
      lineNo: l.lineNo, name: l.name, category: l.category, receiptNo: l.receiptNo ?? "", amount: l.amount.toFixed(2),
    })),
  });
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
  // Parked: nothing new can be marked Done. Putting an old Done line back to Pending stays possible so none is stranded.
  if (done && !config.enableSettle) return fail(res, 403, "Marking an expense Done is switched off. Record the remit as a line in Pumasok na Pera.");
  if (done && new Prisma.Decimal(returned).gt(line.amount)) return fail(res, 400, `The returned sukli cannot be more than the ${line.amount.toFixed(2)} given.`);
  if (done && new Prisma.Decimal(returned).isZero() && note.length < 3) return fail(res, 400, "Nothing was returned, so please add a note saying why.");
  if ((line.status === "DONE") === done) return fail(res, 409, done ? "This line is already marked Done." : "This line is already Pending.");
  if (!done && reason.length < 3) return fail(res, 400, "Please give a reason for putting it back to Pending.");
  if (!done && files.length) return fail(res, 400, "Receipts can only be attached when marking an expense done.");

  // Marking Done needs the approval slip the money was released against and at least one receipt.
  let slipId: number | null = null;
  const kinds: ProofKind[] = [];
  if (done) {
    slipId = parseSlipNumber(body.data.slip);
    if (slipId === null) return fail(res, 400, "Enter the number printed on the approval slip, for example SL-000123.");
    const slip = await prisma.slip.findUnique({ where: { id: slipId }, include: { expense: { select: { id: true } } } });
    if (!slip) return fail(res, 400, `Slip ${formatSlip(slipId)} does not exist.`);
    if (slip.expense) return fail(res, 409, `Slip ${formatSlip(slipId)} was already used for another expense.`);
    for (const f of files) {
      const k = sniffProof(f.buffer);
      if (!k) return fail(res, 400, `"${displayName(f.originalname)}" is not a photo or PDF. Attach a JPG, PNG, WebP or PDF.`);
      kinds.push(k);
    }
    if (line.proofs.length + files.length < 1) return fail(res, 400, "Attach a photo or PDF of the receipt (where the money was spent).");
  }

  // Files are written first and removed again if the database step fails, so a failed save leaves nothing behind.
  const written: string[] = [];
  try {
    const stored: { storedName: string; sha256: string; file: Express.Multer.File; kind: ProofKind }[] = [];
    for (const [i, file] of files.entries()) {
      const w = await writeProof(file.buffer, kinds[i]);
      written.push(w.storedName);
      stored.push({ ...w, file, kind: kinds[i] });
    }
    const updated = await prisma.$transaction(async (tx) => {
      // The status in the filter means a double click (or two tabs) can only settle it once.
      const n = await tx.expenseLine.updateMany({
        where: { id: line.id, status: line.status },
        data: done
          ? { status: "DONE", settledAt: new Date(), settledById: req.user!.id, returnedAmount: returned, returnNote: note || null, slipId }
          : { status: "PENDING", settledAt: null, settledById: null, returnedAmount: 0, returnNote: null, slipId: null },
      });
      if (n.count !== 1) throw new LineError("Someone else just changed this line. Reload.");
      for (const p of stored) {
        await tx.proofFile.create({
          data: {
            expenseLineId: line.id, originalName: displayName(p.file.originalname), storedName: p.storedName,
            mime: p.kind.mime, size: p.file.size, sha256: p.sha256, uploadedById: req.user!.id,
          },
        });
      }
      await audit(tx, req.user!.id, done ? "SETTLE" : "UNSETTLE", r.id, {
        lineNo: line.lineNo, name: line.name, amount: line.amount.toFixed(2),
        ...(done
          ? { returned: new Prisma.Decimal(returned).toFixed(2), note, slip: formatSlip(slipId!), receipts: line.proofs.length + stored.length }
          : { reason, slipReleased: line.slipId ? formatSlip(line.slipId) : null }),
      });
      // Sukli is part of the expected Money Remit, so the sheet's stored figures follow it.
      const sukli = (await tx.expenseLine.aggregate({ where: { reportId: r.id }, _sum: { returnedAmount: true } }))._sum.returnedAmount ?? new Prisma.Decimal(0);
      // Read the sheet's own figures now, not the copy loaded before the transaction: a save may have landed in between.
      const live = await tx.report.findUniqueOrThrow({ where: { id: r.id }, select: { allowance: true, cashBenta: true, totalGastos: true } });
      await tx.report.update({
        where: { id: r.id },
        data: { totalRemitted: sukli, moneyRemit: live.allowance.plus(live.cashBenta).minus(live.totalGastos).plus(sukli) },
      });
      return tx.expenseLine.findUniqueOrThrow({
        where: { id: line.id },
        include: { settledBy: { select: { id: true, name: true } }, slip: true, proofs: { orderBy: { id: "asc" } } },
      });
    });
    res.json({ line: expenseDto(updated, r.reportDate) });
  } catch (e) {
    await removeFiles(written);
    if (e instanceof LineError) return fail(res, e.status, e.message);
    // The slip is unique per expense: if two people claim it at the same moment, the second one lands here.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return fail(res, 409, "That slip was just used for another expense. Choose a different slip.");
    throw e;
  }
}));

/**
 * Attaches receipts (a photo or PDF of the payment, for example a GCash screenshot) to one sales line.
 * Only while the sheet is the encoder's to edit. Receipts are never deleted.
 */
const INCOME_PROOF_MAX = 4;
reportsRouter.post("/:id/incomes/:lineId/proofs", requireRole("ENCODER"), proofUpload, wrap(async (req, res) => {
  const files: Express.Multer.File[] = Array.isArray(req.files) ? req.files : [];
  const r = await loadVisible(req, res);
  if (!r) return;
  if (denied(res, canEdit(r.status))) return;
  const lineId = Number(req.params.lineId);
  if (!Number.isInteger(lineId) || lineId < 1) return fail(res, 400, "Bad sales line id.");
  const line = r.incomes.find((l) => l.id === lineId);
  if (!line) return fail(res, 404, "Sales line not found on this sheet.");
  if (files.length < 1) return fail(res, 400, "Choose a photo or PDF to attach.");
  if (line.proofs.length + files.length > INCOME_PROOF_MAX) return fail(res, 400, `A sales line can have at most ${INCOME_PROOF_MAX} receipts.`);
  const kinds: ProofKind[] = [];
  for (const f of files) {
    const k = sniffProof(f.buffer);
    if (!k) return fail(res, 400, `"${displayName(f.originalname)}" is not a photo or PDF. Attach a JPG, PNG, WebP or PDF.`);
    kinds.push(k);
  }
  const written: string[] = [];
  try {
    const stored: { storedName: string; sha256: string; file: Express.Multer.File; kind: ProofKind }[] = [];
    for (const [i, file] of files.entries()) {
      const w = await writeProof(file.buffer, kinds[i]);
      written.push(w.storedName);
      stored.push({ ...w, file, kind: kinds[i] });
    }
    const updated = await prisma.$transaction(async (tx) => {
      // Re-checked inside the transaction: the sheet may have been published while the files were uploading.
      const open = await tx.report.count({ where: { id: r.id, status: { in: ["DRAFT", "RETURNED"] } } });
      if (open !== 1) throw new LineError("This sheet was just published or approved, so receipts can no longer be added. Reload.");
      for (const p of stored) {
        await tx.proofFile.create({
          data: {
            incomeLineId: line.id, originalName: displayName(p.file.originalname), storedName: p.storedName,
            mime: p.kind.mime, size: p.file.size, sha256: p.sha256, uploadedById: req.user!.id,
          },
        });
      }
      await audit(tx, req.user!.id, "RECEIPT", r.id, { lineNo: line.lineNo, name: line.name, kind: "sale", added: stored.length, receipts: line.proofs.length + stored.length });
      return tx.incomeLine.findUniqueOrThrow({ where: { id: line.id }, include: { proofs: { orderBy: { id: "asc" } } } });
    });
    res.json({ line: incomeDto(updated, r.reportDate) });
  } catch (e) {
    await removeFiles(written);
    if (e instanceof LineError) return fail(res, e.status, e.message);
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
    return void res.json({ report: await numbered(toDto(existing)), created: false });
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

// ---- encoder: save / publish ------------------------------------------------------------------

reportsRouter.put("/:id", requireRole("ENCODER"), wrap(async (req, res) => {
  const r = await loadVisible(req, res);
  if (!r || denied(res, canEdit(r.status))) return;
  const body = saveBody.safeParse(req.body);
  if (!body.success) return fail(res, 400, body.error.issues[0].message);
  const b = dropBlankLines(body.data);
  try {
    await prisma.$transaction(async (tx) => {
      const t = await applySave(tx, r.id, b);
      await audit(tx, req.user!.id, "SAVE", r.id, {
        expenses: b.expenses.length, incomes: b.incomes.length, 
        moneyRemit: t.moneyRemit.toFixed(2), sukli: t.totalRemitted.toFixed(2),
      });
    });
  } catch (e) {
    if (e instanceof LineError) return fail(res, e.status, e.message);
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
      if (n.count !== 1) throw new LineError("This sheet was already published. Reload.");
      // Validate what is stored (not what the browser thinks it saved).
      const stored = toDto((await tx.report.findUniqueOrThrow({ where: { id: r.id }, include: reportInclude })));
      const problems = publishProblems(saveBody.parse(stored));
      if (problems.length) throw new NotReady(problems);
      // The snapshot is the evidence of exactly what the admin was shown.
      await audit(tx, req.user!.id, "PUBLISH", r.id, { totals: stored.totals, expenses: stored.expenses, incomes: stored.incomes });
    });
  } catch (e) {
    if (e instanceof NotReady) return fail(res, 422, "This sheet is not ready to publish.", { problems: e.problems });
    if (e instanceof LineError) return fail(res, e.status, e.message);
    throw e;
  }
  res.json({ report: await numbered(toDto((await load(r.id))!)) });
}));

// ---- admin: approve / return / reopen -----------------------------------------------------------

reportsRouter.post("/:id/approve", requireRole("ADMIN"), wrap(async (req, res) => {
  const r = await loadVisible(req, res);
  if (!r || denied(res, canApprove(r.status, req.user!.id, r.preparedById))) return;
  try {
    await prisma.$transaction(async (tx) => {
      // updateMany with the status in the filter: if two admins click at once, only one wins.
      const n = await tx.report.updateMany({
        where: { id: r.id, status: "PUBLISHED" },
        data: { status: "APPROVED", approvedById: req.user!.id, approvedAt: new Date() },
      });
      if (n.count !== 1) throw new LineError("Someone else just handled this sheet. Reload.");
      await audit(tx, req.user!.id, "APPROVE", r.id, { moneyRemit: r.moneyRemit.toFixed(2), sukli: r.totalRemitted.toFixed(2) });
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
          approvedById: null, approvedAt: null,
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
