import { Prisma } from "@prisma/client";

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);

/**
 * What the person reports when an expense is marked Done: sukli returned, or an overspend (they spent more than they were given).
 * Both at once makes no sense, and an overspend needs a reason. Returns the problem to show, or null.
 */
export function overspendProblem(returned: Prisma.Decimal.Value, overspent: Prisma.Decimal.Value, remarks: string): string | null {
  if (D(overspent).lte(0)) return null;
  if (D(returned).gt(0)) return "An expense cannot have both sukli returned and an overspend.";
  if (remarks.trim().length < 3) return "Say why more than the amount given was spent (Remarks).";
  return null;
}

/** Cash already paid back against one expense: withdrawals that point at it and were not cancelled. */
export function paidBack(withdrawals: { amount: Prisma.Decimal; voidedAt: Date | null }[]): Prisma.Decimal {
  return withdrawals.filter((w) => !w.voidedAt).reduce((n, w) => n.plus(w.amount), D(0));
}

/** What is still owed to the person for this expense. A cancelled payout gives its amount back. */
export function owedBalance(owed: Prisma.Decimal.Value, withdrawals: { amount: Prisma.Decimal; voidedAt: Date | null }[]): Prisma.Decimal {
  return Prisma.Decimal.max(D(0), D(owed).minus(paidBack(withdrawals)));
}

/** Where a payout comes from. DRAWER takes cash out of the sheet's Money Remit; the others are recorded against the expense and move no cash. */
export const PAYOUT_SOURCES = ["DRAWER", "BANK", "GCASH", "PAYROLL", "OTHER"] as const;
export type PayoutSource = (typeof PAYOUT_SOURCES)[number];
export const isCashSource = (s: string) => s === "DRAWER";
