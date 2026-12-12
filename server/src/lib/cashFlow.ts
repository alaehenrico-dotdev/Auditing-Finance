import { Prisma } from "@prisma/client";
import { expectedRemit } from "./reportMath.js";

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const fix = (d: Prisma.Decimal) => d.toFixed(2);

export interface FlowSheet {
  id: number;
  reportDate: Date;
  status: string;
  allowance: Prisma.Decimal;
  cashBenta: Prisma.Decimal;
  cashIn: Prisma.Decimal;
  totalGastos: Prisma.Decimal;
  totalRemitted: Prisma.Decimal;
  totalWithdrawn: Prisma.Decimal;
  moneyRemit: Prisma.Decimal;
  receivedCash: Prisma.Decimal | null;
}

export interface FlowIssue { id: number; date: string; text: string }

/**
 * One row per sheet in date order, with the checks that must hold: the stored Money Remit equals its parts,
 * and each sheet starts with the cash the previous approved sheet closed with. Variance (received minus expected)
 * is shown as counted; it is a finding for the admin, not an arithmetic error.
 * `before` is the closing cash of the latest approved sheet dated before the first row.
 */
export function buildFlow(sheets: FlowSheet[], before: Prisma.Decimal | null) {
  const issues: FlowIssue[] = [];
  let closing = before;
  const rows = sheets.map((s) => {
    const date = s.reportDate.toISOString().slice(0, 10);
    const parts = expectedRemit({ allowance: s.allowance, cashBenta: s.cashBenta, cashIn: s.cashIn, totalGastos: s.totalGastos, totalRemitted: s.totalRemitted, totalWithdrawn: s.totalWithdrawn });
    const mathGap = s.moneyRemit.minus(parts);
    const carryGap = closing ? s.allowance.minus(closing) : null;
    const variance = s.receivedCash ? s.receivedCash.minus(s.moneyRemit) : null;
    if (!mathGap.isZero()) issues.push({ id: s.id, date, text: `Money Remit is off by ${fix(mathGap)} from its parts.` });
    if (carryGap && !carryGap.isZero()) issues.push({ id: s.id, date, text: `Starting cash differs by ${fix(carryGap)} from the previous approved closing cash.` });
    if (variance && !variance.isZero()) issues.push({ id: s.id, date, text: `Variance ${fix(variance)}: received cash differs from the expected Money Remit.` });
    if (s.status === "APPROVED") closing = s.receivedCash ?? s.moneyRemit;
    return {
      id: s.id, date, status: s.status, starting: fix(s.allowance), cashBenta: fix(s.cashBenta), cashIn: fix(s.cashIn), gastos: fix(s.totalGastos),
      sukli: fix(s.totalRemitted), withdrawn: fix(s.totalWithdrawn), expected: fix(s.moneyRemit), received: s.receivedCash ? fix(s.receivedCash) : null,
      variance: variance ? fix(variance) : null, carryGap: carryGap ? fix(carryGap) : null,
    };
  });
  const sum = (pick: (s: FlowSheet) => Prisma.Decimal) => fix(sheets.reduce((n, s) => n.plus(pick(s)), D(0)));
  const approved = sheets.filter((s) => s.status === "APPROVED");
  const totals = {
    cashBenta: sum((s) => s.cashBenta), cashIn: sum((s) => s.cashIn), gastos: sum((s) => s.totalGastos), sukli: sum((s) => s.totalRemitted), withdrawn: sum((s) => s.totalWithdrawn),
    variance: fix(approved.reduce((n, s) => n.plus(s.receivedCash ? s.receivedCash.minus(s.moneyRemit) : 0), D(0))),
  };
  return { rows, totals, issues, opening: sheets[0] ? fix(sheets[0].allowance) : "0.00", closing: closing ? fix(closing) : null };
}
