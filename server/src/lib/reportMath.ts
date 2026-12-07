import { Prisma } from "@prisma/client";

type Money = Prisma.Decimal.Value;
const D = (v: Money) => new Prisma.Decimal(v);

export type PaymentType = "CASH" | "GCASH" | "BANK" | "CREDIT";

export interface ReportInput {
  allowance: Money;
  incomes: { paymentType: PaymentType; amount: Money }[];
  expenses: { amount: Money }[];
  /** Cash that came in but is not a sale (float, top-up). */
  cashIns?: { amount: Money }[];
  /** Sukli: change the people gave back. It is cash in hand, so it adds to the expected remit. */
  returned?: { amount: Money }[];
}

/**
 * The single source of truth for the sheet's arithmetic (the client only mirrors it for display):
 *   Total Benta = every sale; Cash Benta = sales paid in cash
 *   Money Remit = Starting cash + Cash Benta + Cash in - Total Gastos + Sukli   (gas is an expense, so it is inside Gastos)
 */
export function computeReport(input: ReportInput) {
  const sum = (xs: Money[]) => xs.reduce<Prisma.Decimal>((a, x) => a.plus(D(x)), D(0));
  const totalBenta = sum(input.incomes.map((i) => i.amount));
  const cashBenta = sum(input.incomes.filter((i) => i.paymentType === "CASH").map((i) => i.amount));
  const totalGastos = sum(input.expenses.map((e) => e.amount));
  const cashIn = sum((input.cashIns ?? []).map((c) => c.amount));
  const totalRemitted = sum((input.returned ?? []).map((r) => r.amount));
  const moneyRemit = D(input.allowance).plus(cashBenta).plus(cashIn).minus(totalGastos).plus(totalRemitted);
  return {
    totalBenta,
    cashBenta,
    nonCashBenta: totalBenta.minus(cashBenta),
    totalGastos,
    cashIn,
    moneyRemit,
    totalRemitted,
  };
}
