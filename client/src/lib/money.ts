/**
 * Display-side money math in integer centavos. The server recomputes and stores
 * every total; this only drives the live figures on the encoding sheet.
 */

/** Digits and one dot, at most two decimals: matches what the server accepts. */
export function cleanAmount(v: string): string {
  const s = v.replace(/[^\d.]/g, "");
  const dot = s.indexOf(".");
  if (dot === -1) return s;
  return s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, "").slice(0, 2);
}

/** "1,234.5" -> 123450. Blank or invalid -> 0. Extra decimals are truncated. */
export function toCents(input: string): number {
  const cleaned = input.replace(/[,\s₱]/g, "");
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(cleaned);
  if (!m || (m[2] === "" && !m[3])) return 0;
  const sign = m[1] ? -1 : 1;
  const whole = Number(m[2] || "0");
  const frac = Number(((m[3] ?? "") + "00").slice(0, 2));
  return sign * (whole * 100 + frac);
}

export function formatPeso(cents: number): string {
  const abs = Math.abs(cents);
  const s = (abs / 100).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (cents < 0 ? "-" : "") + s;
}

export const PAYMENT_TYPES = ["CASH", "GCASH", "BANK", "CHEQUE", "CREDIT"] as const;
export type PaymentType = (typeof PAYMENT_TYPES)[number];

export const EXPENSE_CATEGORIES = ["GAS", "SUPPLIES", "FARE", "FOOD", "ALLOWANCE", "OTHER"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export interface SheetTotals {
  /** Every sale, whatever the payment type. */
  totalBenta: number;
  /** Sales actually paid in cash: the only sales that end up in the remit. */
  cashBenta: number;
  /** GCash + bank + cheque + credit (utang): recorded, but not physically remitted. */
  nonCashBenta: number;
  byPayment: Record<PaymentType, number>;
  allowance: number;
  /** Starting cash + cash sales (the "=" line on the paper form). */
  cashAvailable: number;
  totalGastos: number;
  /** Cash that came in but is not a sale. */
  cashIn: number;
  byCategory: Record<ExpenseCategory, number>;
  /** Expected cash to hand over. */
  moneyRemit: number;
  /** Sukli: change the people gave back. Counts toward the expected remit. */
  totalRemitted: number;
  /** Cash taken out with the passcode. Comes off the expected remit. */
  withdrawn: number;
}

/** Live withdrawals added up per role, for the "Withdrawn by Admin / Encoder" lines. Cancelled ones are left out. */
export function withdrawnByRole(withdrawals: { amount: string; voidedAt: string | null; by: { role: "ADMIN" | "ENCODER" } }[]): { role: "ADMIN" | "ENCODER"; cents: number }[] {
  return ((["ADMIN", "ENCODER"] as const)
    .map((role) => ({ role, cents: withdrawals.filter((w) => !w.voidedAt && w.by.role === role).reduce((n, w) => n + toCents(w.amount), 0) }))
    .filter((x) => x.cents !== 0));
}

/**
 *   Money Remit = Starting cash + Cash Benta + Cash in - Total Gastos + Sukli - Withdrawn
 * Gas is an expense category, so it is inside Total Gastos (and shown on its own line).
 */
export function computeSheet(args: {
  incomes: { payment: PaymentType; amount: string; chequeInRemit?: boolean }[];
  expenses: { category: ExpenseCategory; amount: string }[];
  allowance: string;
  cashIns?: { amount: string }[];
  /** Returned sukli of the Done expense lines. */
  returned?: { amount: string }[];
  /** Total withdrawn so far, in centavos (the server's figure). */
  withdrawn?: number;
}): SheetTotals {
  const byPayment: Record<PaymentType, number> = { CASH: 0, GCASH: 0, BANK: 0, CHEQUE: 0, CREDIT: 0 };
  let chequeCash = 0;
  for (const r of args.incomes) {
    byPayment[r.payment] += toCents(r.amount);
    if (r.payment === "CHEQUE" && r.chequeInRemit) chequeCash += toCents(r.amount); // a cheque the encoder chose to count in the remit
  }

  const byCategory: Record<ExpenseCategory, number> = { GAS: 0, SUPPLIES: 0, FARE: 0, FOOD: 0, ALLOWANCE: 0, OTHER: 0 };
  for (const r of args.expenses) byCategory[r.category] += toCents(r.amount);

  const totalBenta = Object.values(byPayment).reduce((a, b) => a + b, 0);
  const cashBenta = byPayment.CASH + chequeCash;
  const allowance = toCents(args.allowance);
  const totalGastos = Object.values(byCategory).reduce((a, b) => a + b, 0);
  const totalRemitted = (args.returned ?? []).reduce((a, r) => a + toCents(r.amount), 0);
  const cashIn = (args.cashIns ?? []).reduce((a, r) => a + toCents(r.amount), 0);
  const withdrawn = args.withdrawn ?? 0;
  const moneyRemit = allowance + cashBenta + cashIn - totalGastos + totalRemitted - withdrawn;

  return {
    totalBenta,
    cashBenta,
    nonCashBenta: totalBenta - cashBenta,
    byPayment,
    allowance,
    cashAvailable: allowance + cashBenta,
    totalGastos,
    cashIn,
    byCategory,
    moneyRemit,
    totalRemitted,
    withdrawn,
  };
}
