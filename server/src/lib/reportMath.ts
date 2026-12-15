import { Prisma } from "@prisma/client";

type Money = Prisma.Decimal.Value;
const D = (v: Money) => new Prisma.Decimal(v);

export type PaymentType = "CASH" | "GCASH" | "BANK" | "CREDIT" | "CHEQUE";

export interface ReportInput {
  allowance: Money;
  incomes: { paymentType: PaymentType; amount: Money; chequeInRemit?: boolean }[];
  expenses: { amount: Money }[];
  /** Cash that came in but is not a sale (float, top-up). */
  cashIns?: { amount: Money }[];
  /** Sukli: change the people gave back. It is cash in hand, so it adds to the expected remit. */
  returned?: { amount: Money }[];
  /** Cash taken out with the passcode (voided ones are not passed in). */
  withdrawals?: { amount: Money }[];
}

/** The expected cash to hand over. The one formula every stored Money Remit goes through. */
export function expectedRemit(p: { allowance: Money; cashBenta: Money; cashIn: Money; totalGastos: Money; totalRemitted: Money; totalWithdrawn: Money }) {
  return D(p.allowance).plus(p.cashBenta).plus(p.cashIn).minus(p.totalGastos).plus(p.totalRemitted).minus(p.totalWithdrawn);
}

/**
 * The single source of truth for the sheet's arithmetic (the client only mirrors it for display):
 *   Total Benta = every sale; Cash Benta = sales paid in cash
 *   Money Remit = Starting cash + Cash Benta + Cash in - Total Gastos + Sukli - Withdrawn   (gas is an expense, so it is inside Gastos)
 */
/** A sale is cash for the remit when it was paid in cash, or by a cheque the encoder chose to add to the expected remit. */
export const countsAsCash = (i: { paymentType: PaymentType; chequeInRemit?: boolean | null }) => i.paymentType === "CASH" || (i.paymentType === "CHEQUE" && !!i.chequeInRemit);

export function computeReport(input: ReportInput) {
  const sum = (xs: Money[]) => xs.reduce<Prisma.Decimal>((a, x) => a.plus(D(x)), D(0));
  const totalBenta = sum(input.incomes.map((i) => i.amount));
  const cashBenta = sum(input.incomes.filter(countsAsCash).map((i) => i.amount));
  const totalGastos = sum(input.expenses.map((e) => e.amount));
  const cashIn = sum((input.cashIns ?? []).map((c) => c.amount));
  const totalRemitted = sum((input.returned ?? []).map((r) => r.amount));
  const totalWithdrawn = sum((input.withdrawals ?? []).map((w) => w.amount));
  const moneyRemit = expectedRemit({ allowance: input.allowance, cashBenta, cashIn, totalGastos, totalRemitted, totalWithdrawn });
  return {
    totalBenta,
    cashBenta,
    nonCashBenta: totalBenta.minus(cashBenta),
    totalGastos,
    cashIn,
    moneyRemit,
    totalRemitted,
    totalWithdrawn,
  };
}
