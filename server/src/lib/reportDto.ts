import { Prisma, type Report } from "@prisma/client";
import { varianceNote } from "./variance.js";
import { formatSlip } from "./slipNumber.js";

/** The receipts a line shows: the ones taken off it (hidden, never deleted) are left out. */
export const livePhotos = { where: { removedAt: null }, orderBy: { id: "asc" } } as const;

export const reportInclude = {
  expenses: { orderBy: { lineNo: "asc" }, include: { settledBy: { select: { id: true, name: true } }, slip: true, proofs: livePhotos } },
  incomes: { orderBy: { lineNo: "asc" }, include: { proofs: livePhotos, slip: true } },
  cashIns: { orderBy: { lineNo: "asc" }, include: { addedBy: { select: { name: true } } } },
  withdrawals: { orderBy: { id: "asc" }, include: { createdBy: { select: { id: true, name: true, role: true } }, voidedBy: { select: { id: true, name: true } }, expenseLine: { select: { name: true } } } },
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
    liquidatedAmount: money(l.liquidatedAmount),
    returnedExcess: money(l.returnedExcess),
    owed: money(l.owedAmount),
    returnNote: l.returnNote ?? "",
    liquidationRemarks: l.liquidationRemarks ?? "",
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
    chequeInRemit: l.chequeInRemit,
    ref: l.ref ?? "",
    slip: l.slip ? formatSlip(l.slip.id, "PUMASOK") : "",
    amount: money(l.amount),
    estimated: l.estimatedAmount ? money(l.estimatedAmount) : "",
    gapNote: l.gapNote ?? "",
    status: l.status,
    settledAt: iso(l.settledAt),
    proofs: l.proofs.map((p) => ({ id: p.id, name: p.originalName, mime: p.mime, size: p.size, at: p.createdAt.toISOString() })),
  };
}

/** Decimals leave the server as strings: JSON numbers would reintroduce float rounding. */
/** Cash confirmed at approval, the difference from the expected amount, and the automatic note for it. All worked out here. */
function receivedFigures(r: FullReport) {
  if (r.receivedCash === null) return { receivedCash: null, variance: null, varianceNote: "" };
  const pending = r.expenses.filter((l) => l.status === "PENDING").reduce((n, l) => n.plus(l.amount), new Prisma.Decimal(0));
  return {
    receivedCash: money(r.receivedCash),
    variance: money(r.receivedCash.minus(r.moneyRemit)),
    varianceNote: varianceNote(r.moneyRemit, r.receivedCash, pending),
  };
}

const totalsDto = (r: Report) => ({
  totalBenta: money(r.totalBenta),
  cashBenta: money(r.cashBenta),
  nonCashBenta: money(r.nonCashBenta),
  totalGastos: money(r.totalGastos),
  cashIn: money(r.cashIn),
  moneyRemit: money(r.moneyRemit),
  totalRemitted: money(r.totalRemitted),
  totalWithdrawn: money(r.totalWithdrawn),
});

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
    startingChoice: r.startingChoice,
    startingNote: r.startingNote ?? "",
    ...receivedFigures(r),
    remarks: r.remarks ?? "",
    totals: totalsDto(r),
    expenses: r.expenses.map((l) => expenseDto(l, r.reportDate)),
    incomes: r.incomes.map((l) => incomeDto(l, r.reportDate)),
    cashIns: r.cashIns.map((c) => ({ id: c.id, name: c.source, note: c.note ?? "", amount: money(c.amount), at: iso(c.addedAt), by: c.addedBy?.name ?? null })),
    withdrawals: r.withdrawals.map((w) => ({
      id: w.id, amount: money(w.amount), reason: w.reason, by: w.createdBy, at: w.createdAt.toISOString(),
      voidedAt: iso(w.voidedAt), voidedBy: w.voidedBy, voidReason: w.voidReason ?? "",
      forExpense: w.expenseLine?.name ?? null,
      source: w.source,
    })),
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

/** A list row needs no lines or receipts, so they are not read. */
export const summaryInclude = {
  preparedBy: reportInclude.preparedBy,
  approvedBy: reportInclude.approvedBy,
} satisfies Prisma.ReportInclude;

/** Slim row for lists. */
export function toSummary(r: Prisma.ReportGetPayload<{ include: typeof summaryInclude }>) {
  return {
    id: r.id, reportDate: day(r.reportDate), status: r.status, totals: totalsDto(r), preparedBy: r.preparedBy, publishedAt: iso(r.publishedAt),
    approvedBy: r.approvedBy, approvedAt: iso(r.approvedAt), returnReason: r.returnReason ?? "", updatedAt: r.updatedAt.toISOString(),
  };
}
