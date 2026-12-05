import type { Prisma } from "@prisma/client";
import { formatSlip } from "./slipNumber.js";

/** The receipts a line shows: the ones taken off it (hidden, never deleted) are left out. */
export const livePhotos = { where: { removedAt: null }, orderBy: { id: "asc" } } as const;

export const reportInclude = {
  expenses: { orderBy: { lineNo: "asc" }, include: { settledBy: { select: { id: true, name: true } }, slip: true, proofs: livePhotos } },
  incomes: { orderBy: { lineNo: "asc" }, include: { proofs: livePhotos } },
  preparedBy: { select: { id: true, name: true } },
  approvedBy: { select: { id: true, name: true } },
  returnedBy: { select: { id: true, name: true } },
} satisfies Prisma.ReportInclude;

type FullReport = Prisma.ReportGetPayload<{ include: typeof reportInclude }>;

const money = (d: Prisma.Decimal) => d.toFixed(2);
const day = (d: Date) => d.toISOString().slice(0, 10);
const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function expenseDto(l: FullReport["expenses"][number], sheetDate: Date) {
  return {
    id: l.id,
    date: day(l.lineDate ?? sheetDate),
    name: l.name,
    category: l.category,
    receiptNo: l.receiptNo ?? "",
    amount: money(l.amount),
    status: l.status,
    returnedAmount: money(l.returnedAmount),
    returnNote: l.returnNote ?? "",
    settledAt: iso(l.settledAt),
    settledBy: l.settledBy,
    slip: l.slip ? { id: l.slip.id, number: formatSlip(l.slip.id) } : null,
    proofs: l.proofs.map((p) => ({ id: p.id, name: p.originalName, mime: p.mime, size: p.size, at: p.createdAt.toISOString() })),
  };
}

export function incomeDto(l: FullReport["incomes"][number], sheetDate: Date) {
  return {
    id: l.id,
    date: day(l.lineDate ?? sheetDate),
    name: l.name,
    area: l.area ?? "",
    vehicle: l.vehicle ?? "",
    paymentType: l.paymentType,
    ref: l.ref ?? "",
    amount: money(l.amount),
    proofs: l.proofs.map((p) => ({ id: p.id, name: p.originalName, mime: p.mime, size: p.size, at: p.createdAt.toISOString() })),
  };
}

/** Decimals leave the server as strings: JSON numbers would reintroduce float rounding. */
export function toDto(r: FullReport) {
  return {
    id: r.id,
    reportDate: day(r.reportDate),
    status: r.status,
    branch: r.branch ?? "",
    timeStart: r.timeStart ?? "",
    timeEnd: r.timeEnd ?? "",
    otApproved: r.otApproved,
    otApprovedBy: r.otApprovedBy ?? "",
    allowance: money(r.allowance),
    remarks: r.remarks ?? "",
    totals: {
      totalBenta: money(r.totalBenta),
      cashBenta: money(r.cashBenta),
      nonCashBenta: money(r.nonCashBenta),
      totalGastos: money(r.totalGastos),
      moneyRemit: money(r.moneyRemit),
      totalRemitted: money(r.totalRemitted),
    },
    expenses: r.expenses.map((l) => expenseDto(l, r.reportDate)),
    incomes: r.incomes.map((l) => incomeDto(l, r.reportDate)),
    preparedBy: r.preparedBy,
    publishedAt: iso(r.publishedAt),
    approvedBy: r.approvedBy,
    approvedAt: iso(r.approvedAt),
    returnedBy: r.returnedBy,
    returnedAt: iso(r.returnedAt),
    returnReason: r.returnReason ?? "",
    updatedAt: r.updatedAt.toISOString(),
  };
}

export type ReportDto = ReturnType<typeof toDto>;

/** Slim row for lists. */
export function toSummary(r: FullReport) {
  const { id, reportDate, status, totals, preparedBy, publishedAt, approvedBy, approvedAt, returnReason, updatedAt } = toDto(r);
  return { id, reportDate, status, totals, preparedBy, publishedAt, approvedBy, approvedAt, returnReason, updatedAt };
}
