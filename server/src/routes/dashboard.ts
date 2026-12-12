import { Prisma } from "@prisma/client";
import { Router } from "express";
import { prisma } from "../db.js";
import { isRealDate } from "../lib/schemas.js";
import { requireAuth, requireRole, wrap } from "../middleware/auth.js";
import { requirePasswordChanged } from "../middleware/passwordGate.js";

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth, requirePasswordChanged, requireRole("ADMIN"));

const ZERO = new Prisma.Decimal(0);
const sum = (xs: Prisma.Decimal[]) => xs.reduce((n, x) => n.plus(x), ZERO);
const day = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
const validDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && isRealDate(v);

/** Everything the admin needs to see at a glance. Draft sheets are never included (admins do not see drafts). */
dashboardRouter.get("/", wrap(async (req, res) => {
  const days = [7, 30, 90, 365].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  const to = asDate(validDay(req.query.today) ? req.query.today : day(new Date()));
  const from = new Date(to.getTime() - (days - 1) * 86_400_000);
  const overdueCut = validDay(req.query.overdueBefore) ? asDate(req.query.overdueBefore) : null;

  const inRange: Prisma.ReportWhereInput = { status: { not: "DRAFT" }, reportDate: { gte: from, lte: to } };
  const submitted: Prisma.ReportWhereInput = { status: { in: ["PUBLISHED", "APPROVED"] }, reportDate: { gte: from, lte: to } };
  const openLines: Prisma.ExpenseLineWhereInput = { status: "PENDING", report: { status: { not: "DRAFT" } } };

  const [sheets, byCategory, byPayment, byRoute, pending, slipTotal, slipUsed, doneNoReceipt, saleNoProof, events] = await Promise.all([
    prisma.report.findMany({
      where: inRange, orderBy: { reportDate: "asc" },
      select: {
        id: true, reportDate: true, status: true, totalBenta: true, cashBenta: true, nonCashBenta: true, totalGastos: true, cashIn: true,
        totalRemitted: true, moneyRemit: true, receivedCash: true, publishedAt: true, approvedAt: true, preparedBy: { select: { name: true } },
      },
    }),
    prisma.expenseLine.groupBy({ by: ["category"], where: { report: submitted }, _sum: { amount: true }, _count: { _all: true } }),
    prisma.incomeLine.groupBy({ by: ["paymentType"], where: { report: submitted }, _sum: { amount: true }, _count: { _all: true } }),
    prisma.incomeLine.groupBy({ by: ["vehicle"], where: { report: submitted }, _sum: { amount: true }, _count: { _all: true } }),
    prisma.expenseLine.findMany({
      where: openLines,
      select: { id: true, name: true, amount: true, liquidatedAmount: true, returnedExcess: true, lineDate: true, report: { select: { reportDate: true } } },
    }),
    prisma.slip.count({ where: { batch: { kind: "CASH_ADVANCE" } } }),
    prisma.slip.count({ where: { expense: { isNot: null } } }),
    prisma.expenseLine.count({ where: { status: "DONE", report: inRange, proofs: { none: { removedAt: null } } } }),
    prisma.incomeLine.count({ where: { paymentType: { not: "CASH" }, report: inRange, proofs: { none: { removedAt: null } } } }),
    prisma.auditLog.findMany({ orderBy: { id: "desc" }, take: 15, include: { user: { select: { name: true } } } }),
  ]);

  const counted = sheets.filter((s) => s.status === "PUBLISHED" || s.status === "APPROVED");
  const approved = sheets.filter((s) => s.status === "APPROVED");
  const waiting = sheets.filter((s) => s.status === "PUBLISHED");
  const received = approved.filter((s) => s.receivedCash !== null);
  const variances = received.map((s) => ({ s, v: s.receivedCash!.minus(s.moneyRemit) })).filter((x) => !x.v.isZero());

  // Pending cash advances: what was given, what is accounted for, what is still out.
  const balance = (l: (typeof pending)[number]) => l.amount.minus(l.liquidatedAmount).minus(l.returnedExcess);
  const isOverdue = (l: (typeof pending)[number]) => overdueCut !== null && (l.lineDate ?? l.report.reportDate) < overdueCut;
  const people = new Map<string, { name: string; count: number; given: Prisma.Decimal; outstanding: Prisma.Decimal; overdue: number }>();
  for (const l of pending) {
    const key = l.name.trim().toUpperCase() || "(NO NAME)";
    const p = people.get(key) ?? { name: l.name.trim() || "(no name)", count: 0, given: ZERO, outstanding: ZERO, overdue: 0 };
    p.count += 1;
    p.given = p.given.plus(l.amount);
    p.outstanding = p.outstanding.plus(balance(l));
    if (isOverdue(l)) p.overdue += 1;
    people.set(key, p);
  }

  const reportDates = new Map(
    (await prisma.report.findMany({ where: { id: { in: [...new Set(events.map((e) => e.entityId))] } }, select: { id: true, reportDate: true } })).map((r) => [r.id, day(r.reportDate)]),
  );
  const pct = (part: Prisma.Decimal, whole: Prisma.Decimal) => (whole.isZero() ? 0 : Number(part.div(whole).times(100).toFixed(1)));

  res.json({
    range: { from: day(from), to: day(to), days },
    sheets: {
      total: sheets.length, waiting: waiting.length, approved: approved.length, returned: sheets.filter((s) => s.status === "RETURNED").length,
      oldestWaiting: waiting.length ? day(waiting[0].reportDate) : null,
    },
    money: {
      totalBenta: sum(counted.map((s) => s.totalBenta)).toFixed(2),
      cashBenta: sum(counted.map((s) => s.cashBenta)).toFixed(2),
      nonCashBenta: sum(counted.map((s) => s.nonCashBenta)).toFixed(2),
      totalGastos: sum(counted.map((s) => s.totalGastos)).toFixed(2),
      cashIn: sum(counted.map((s) => s.cashIn)).toFixed(2),
      sukli: sum(counted.map((s) => s.totalRemitted)).toFixed(2),
      expectedRemit: sum(received.map((s) => s.moneyRemit)).toFixed(2),
      receivedRemit: sum(received.map((s) => s.receivedCash!)).toFixed(2),
      variance: sum(variances.map((x) => x.v)).toFixed(2),
      net: sum(counted.map((s) => s.totalBenta.minus(s.totalGastos))).toFixed(2),
    },
    variances: variances.map(({ s, v }) => ({ id: s.id, date: day(s.reportDate), expected: s.moneyRemit.toFixed(2), received: s.receivedCash!.toFixed(2), variance: v.toFixed(2) })),
    daily: counted.map((s) => ({ id: s.id, date: day(s.reportDate), status: s.status, benta: s.totalBenta.toFixed(2), gastos: s.totalGastos.toFixed(2), remit: s.moneyRemit.toFixed(2), net: s.totalBenta.minus(s.totalGastos).toFixed(2) })),
    waiting: waiting.map((s) => ({ id: s.id, date: day(s.reportDate), by: s.preparedBy.name, publishedAt: s.publishedAt?.toISOString() ?? null, remit: s.moneyRemit.toFixed(2) })),
    cashAdvances: {
      open: pending.length,
      overdue: pending.filter(isOverdue).length,
      given: sum(pending.map((l) => l.amount)).toFixed(2),
      liquidated: sum(pending.map((l) => l.liquidatedAmount)).toFixed(2),
      returnedExcess: sum(pending.map((l) => l.returnedExcess)).toFixed(2),
      outstanding: sum(pending.map(balance)).toFixed(2),
      share: { spent: pct(sum(pending.map((l) => l.liquidatedAmount)), sum(pending.map((l) => l.amount))), returned: pct(sum(pending.map((l) => l.returnedExcess)), sum(pending.map((l) => l.amount))), out: pct(sum(pending.map(balance)), sum(pending.map((l) => l.amount))) },
      people: [...people.values()].sort((a, b) => b.outstanding.comparedTo(a.outstanding)).slice(0, 8)
        .map((p) => ({ name: p.name, count: p.count, given: p.given.toFixed(2), outstanding: p.outstanding.toFixed(2), overdue: p.overdue })),
    },
    expensesByCategory: byCategory.map((r) => ({ category: r.category, count: r._count._all, amount: (r._sum.amount ?? ZERO).toFixed(2) })).sort((a, b) => Number(b.amount) - Number(a.amount)),
    salesByPayment: byPayment.map((r) => ({ type: r.paymentType, count: r._count._all, amount: (r._sum.amount ?? ZERO).toFixed(2) })).sort((a, b) => Number(b.amount) - Number(a.amount)),
    salesByRoute: byRoute.map((r) => ({ name: r.vehicle?.trim() || "(no route)", count: r._count._all, amount: (r._sum.amount ?? ZERO).toFixed(2) })).sort((a, b) => Number(b.amount) - Number(a.amount)).slice(0, 8),
    checks: {
      doneWithoutReceipt: doneNoReceipt,
      nonCashSalesWithoutProof: saleNoProof,
      varianceSheets: variances.length,
      nonCashShare: pct(sum(counted.map((s) => s.nonCashBenta)), sum(counted.map((s) => s.totalBenta))),
    },
    slips: { total: slipTotal, used: slipUsed, open: slipTotal - slipUsed },
    activity: events.map((e) => ({
      id: e.id, action: e.action, by: e.user.name, at: e.createdAt.toISOString(),
      reportId: e.entity === "Report" ? e.entityId : null, reportDate: e.entity === "Report" ? reportDates.get(e.entityId) ?? null : null,
    })),
  });
}));
