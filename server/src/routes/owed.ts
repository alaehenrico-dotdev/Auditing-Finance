import { Prisma } from "@prisma/client";
import { Router } from "express";
import { prisma } from "../db.js";
import { owedBalance, paidBack } from "../lib/reimbursement.js";
import { requireAuth, wrap } from "../middleware/auth.js";
import { requirePasswordChanged } from "../middleware/passwordGate.js";

/**
 * Expenses where the person spent more than they were given and has not been paid back in full, oldest first.
 * An encoder sees their own sheets, an admin everyone's (never drafts). Mounted before the /:id routes.
 */
export const owedRouter = Router();
owedRouter.use(requireAuth, requirePasswordChanged);

owedRouter.get("/owed/expenses", wrap(async (req, res) => {
  const u = req.user!;
  const lines = await prisma.expenseLine.findMany({
    where: { status: "DONE", owedAmount: { gt: 0 }, report: u.role === "ADMIN" ? { status: { not: "DRAFT" } } : { preparedById: u.id } },
    include: { report: { select: { id: true, reportDate: true } }, reimbursements: { select: { amount: true, voidedAt: true } } },
    orderBy: [{ report: { reportDate: "asc" } }, { lineNo: "asc" }],
  });
  const open = lines.map((l) => ({ l, balance: owedBalance(l.owedAmount, l.reimbursements) })).filter((x) => x.balance.gt(0));
  res.json({
    total: open.length,
    totalOwed: open.reduce((n, x) => n.plus(x.balance), new Prisma.Decimal(0)).toFixed(2),
    lines: open.map(({ l, balance }) => ({
      id: l.id, reportId: l.report.id, reportDate: l.report.reportDate.toISOString().slice(0, 10), name: l.name,
      owed: l.owedAmount.toFixed(2), paid: paidBack(l.reimbursements).toFixed(2), balance: balance.toFixed(2),
    })),
  });
}));

/**
 * Every overspend ever recorded, open or paid, with its payouts (cancelled ones marked), newest first.
 * `status` = open | paid | all, `q` matches the expense name, `from`/`to` bound the sheet date. Same visibility as the open list.
 */
owedRouter.get("/owed/history", wrap(async (req, res) => {
  const u = req.user!;
  const status = req.query.status === "open" || req.query.status === "paid" ? req.query.status : "all";
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 60) : "";
  const offset = Math.max(0, Number.parseInt(String(req.query.offset ?? "0"), 10) || 0);
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? "10"), 10) || 10));
  // Sheet date range (YYYY-MM-DD, both ends included); anything else is ignored.
  const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? new Date(`${v}T00:00:00.000Z`) : null);
  const from = day(req.query.from), to = day(req.query.to);
  const lines = await prisma.expenseLine.findMany({
    where: {
      status: "DONE", owedAmount: { gt: 0 }, ...(q ? { name: { contains: q } } : {}),
      report: {
        ...(u.role === "ADMIN" ? { status: { not: "DRAFT" as const } } : { preparedById: u.id }),
        ...(from || to ? { reportDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
      },
    },
    include: {
      report: { select: { id: true, reportDate: true } },
      reimbursements: { select: { id: true, amount: true, source: true, reason: true, createdAt: true, voidedAt: true, voidReason: true, createdBy: { select: { name: true } } }, orderBy: { createdAt: "asc" } },
    },
    orderBy: [{ report: { reportDate: "desc" } }, { lineNo: "desc" }],
  });
  const rows = lines.map((l) => {
    const balance = owedBalance(l.owedAmount, l.reimbursements);
    return { l, balance, paid: paidBack(l.reimbursements) };
  }).filter((x) => status === "all" || (status === "open" ? x.balance.gt(0) : x.balance.lte(0)));
  res.json({
    total: rows.length,
    totalOwed: rows.reduce((n, x) => n.plus(x.balance), new Prisma.Decimal(0)).toFixed(2),
    totalPaid: rows.reduce((n, x) => n.plus(x.paid), new Prisma.Decimal(0)).toFixed(2),
    lines: rows.slice(offset, offset + limit).map(({ l, balance, paid }) => ({
      id: l.id, reportId: l.report.id, reportDate: l.report.reportDate.toISOString().slice(0, 10), name: l.name,
      owed: l.owedAmount.toFixed(2), paid: paid.toFixed(2), balance: balance.toFixed(2),
      payouts: l.reimbursements.map((w) => ({
        id: w.id, amount: w.amount.toFixed(2), source: w.source, reason: w.reason, by: w.createdBy.name,
        at: w.createdAt.toISOString(), voided: !!w.voidedAt, voidReason: w.voidReason ?? "",
      })),
    })),
  });
}));
