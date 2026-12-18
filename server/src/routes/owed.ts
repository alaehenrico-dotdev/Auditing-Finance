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
