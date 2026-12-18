import { Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { findMissingDays } from "../lib/missingSheets.js";
import { buildFlow } from "../lib/cashFlow.js";
import { previousClosing } from "../lib/cashCarry.js";
import { flowExceptions, type ExceptionEvent } from "../lib/flowExceptions.js";
import { requireAuth, requireRole, wrap } from "../middleware/auth.js";
import { requirePasswordChanged } from "../middleware/passwordGate.js";

/** Admin-only monitoring (cash flow) over a date range: every published or approved sheet in order, and whether the cash carries from day to day. */
export const flowRouter = Router();
flowRouter.use(requireAuth, requirePasswordChanged, requireRole("ADMIN"));

const MAX_DAYS = 366;
const safeJson = (s: string | null): Record<string, unknown> => { try { const v = s ? JSON.parse(s) : {}; return v && typeof v === "object" ? v : {}; } catch { return {}; } };
const toDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => toDate(s).toISOString().slice(0, 10) === s, "That date does not exist.");
const query = z.object({ from: day, to: day })
  .refine((q) => q.from <= q.to, { message: "The start date is after the end date." })
  .refine((q) => (toDate(q.to).getTime() - toDate(q.from).getTime()) / 86_400_000 < MAX_DAYS, { message: `Choose at most ${MAX_DAYS} days.` });

flowRouter.get("/", wrap(async (req, res) => {
  const q = query.safeParse(req.query);
  if (!q.success) return void res.status(400).json({ error: q.error.issues[0]?.message ?? "Check the dates." });
  const from = toDate(q.data.from);
  const sheets = await prisma.report.findMany({
    where: { status: { in: ["PUBLISHED", "APPROVED"] }, reportDate: { gte: from, lte: toDate(q.data.to) } },
    orderBy: { reportDate: "asc" },
    select: {
      id: true, reportDate: true, status: true, allowance: true, cashBenta: true, cashIn: true, totalGastos: true, totalRemitted: true, totalWithdrawn: true, moneyRemit: true, receivedCash: true,
      totalBenta: true, nonCashBenta: true, publishedAt: true, approvedAt: true, approvedById: true,
      preparedBy: { select: { name: true } }, approvedBy: { select: { name: true } },
      cashIns: { orderBy: { lineNo: "asc" }, select: { source: true, amount: true, addedAt: true, addedBy: { select: { name: true } } } },
      withdrawals: { where: { source: "DRAWER" }, orderBy: { id: "asc" }, select: { amount: true, reason: true, createdAt: true, voidedAt: true, voidReason: true, createdBy: { select: { name: true } } } },
      expenses: { where: { status: "PENDING" }, select: { amount: true } },
    },
  });
  const flow = buildFlow(sheets, await previousClosing(prisma, from));
  const iso = (d: Date | null) => d?.toISOString() ?? null;
  const detail = new Map(sheets.map((x) => [x.id, {
    totalBenta: x.totalBenta.toFixed(2), nonCashBenta: x.nonCashBenta.toFixed(2),
    preparedBy: x.preparedBy.name, approvedBy: x.approvedBy?.name ?? null, publishedAt: iso(x.publishedAt), approvedAt: iso(x.approvedAt),
    pending: { count: x.expenses.length, amount: x.expenses.reduce((n, l) => n.plus(l.amount), new Prisma.Decimal(0)).toFixed(2) },
    deposits: x.cashIns.map((c) => ({ source: c.source, amount: c.amount.toFixed(2), at: iso(c.addedAt), by: c.addedBy?.name ?? null })),
    withdrawals: x.withdrawals.map((w) => ({ amount: w.amount.toFixed(2), reason: w.reason, at: w.createdAt.toISOString(), by: w.createdBy.name, voidedAt: iso(w.voidedAt), voidReason: w.voidReason ?? "" })),
  }]));
  const events = await prisma.auditLog.findMany({
    where: { entity: "Report", entityId: { in: sheets.map((x) => x.id) }, action: { in: ["RETURN", "REOPEN", "WITHDRAW", "WITHDRAW_VOID", "CASH_IN", "OPENING"] } },
    orderBy: { id: "asc" },
    select: { action: true, entityId: true, userId: true, detail: true, createdAt: true, user: { select: { name: true } } },
  });
  const parsed: ExceptionEvent[] = events.map((a) => ({ action: a.action, sheetId: a.entityId, userId: a.userId, userName: a.user.name, at: a.createdAt, detail: safeJson(a.detail) }));
  const exceptions = flowExceptions(sheets.map((x) => ({ id: x.id, date: x.reportDate.toISOString().slice(0, 10), approvedById: x.approvedById })), parsed);
  res.json({ ...flow, exceptions, missing: await findMissingDays(q.data.from, q.data.to), rows: flow.rows.map((r) => ({ ...r, ...detail.get(r.id)! })) });
}));
