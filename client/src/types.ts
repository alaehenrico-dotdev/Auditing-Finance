export type Role = "ENCODER" | "ADMIN";
export type Status = "DRAFT" | "PUBLISHED" | "APPROVED" | "RETURNED";
export type PaymentType = "CASH" | "GCASH" | "BANK" | "CREDIT";
export type ExpenseCategory = "GAS" | "SUPPLIES" | "FARE" | "FOOD" | "ALLOWANCE" | "OTHER";

export interface User { id: number; name: string; username: string; role: Role; mustChangePassword?: boolean }

export type ExpenseStatus = "PENDING" | "DONE";
type Person = { id: number; name: string } | null;

/** One expense: money released to `name`. Pending until they remit, then Done. */
export interface ExpenseLine {
  /** Set once the line has been saved. Used to keep its Pending/Done state when the sheet is saved again. */
  id?: number;
  name: string;
  category: ExpenseCategory;
  receiptNo: string;
  /** The day this expense happened, YYYY-MM-DD. Empty on a new line means the sheet's date. */
  date: string;
  amount: string;
  status: ExpenseStatus;
  /** Sukli: how much of `amount` came back when the line was marked Done. */
  returnedAmount: string;
  returnNote: string;
  settledAt: string | null;
  settledBy: Person;
  /** The approval slip the money was released against (set when the line is Done). */
  slip?: SlipRef | null;
  /** Receipt photos/PDFs attached when the line was marked Done. */
  proofs?: ProofRef[];
}

export interface SlipRef { id: number; number: string }
export interface ProofRef { id: number; name: string; mime: string; size: number; /** When it was received, ISO. */ at: string }
/** One sale / money in. `name` is who remitted it. */
export interface IncomeLine {
  /** Set once the line has been saved: it keeps its receipts when the sheet is saved again. */
  id?: number;
  /** The day this sale happened, YYYY-MM-DD. Empty on a new line means the sheet's date. */
  date: string;
  name: string; area: string; vehicle: string; paymentType: PaymentType; ref: string; amount: string;
  /** Photos/PDFs of the payment (for example a GCash screenshot). */
  proofs?: ProofRef[];
}
/** The part of a sale the browser sends when saving. Receipts go through their own upload call. */
export type IncomeInput = Pick<IncomeLine, "id" | "name" | "area" | "vehicle" | "paymentType" | "ref" | "amount"> & { date?: string };

/** The part of an expense the browser sends: status is changed only through the settle call. */
export type ExpenseInput = Pick<ExpenseLine, "id" | "name" | "category" | "receiptNo" | "amount"> & { date?: string };

/** What the browser sends when saving. Totals are never sent: the server computes them. */
export interface SavePayload {
  branch: string;
  timeStart: string;
  timeEnd: string;
  otApproved: boolean;
  otApprovedBy: string;
  allowance: string;
  remarks: string;
  expenses: ExpenseInput[];
  incomes: IncomeInput[];
}

export interface Totals { totalBenta: string; cashBenta: string; nonCashBenta: string; totalGastos: string; moneyRemit: string; totalRemitted: string }
/** What the encoder says when marking an expense Done or putting it back. */
export interface SettleInput {
  done: boolean;
  reason?: string;
  returned?: string;
  note?: string;
  /** Slip number from the printed approval slip (required when done). */
  slip?: string;
  /** Receipt photos or PDFs (at least one is needed when done and none are attached yet). */
  files?: File[];
}

export interface ReportDto extends Omit<SavePayload, "expenses" | "incomes"> {
  expenses: ExpenseLine[];
  incomes: IncomeLine[];
  id: number;
  /** Sheet number shown to people (the Nth sheet made), not the database id. */
  no: number;
  reportDate: string;
  status: Status;
  totals: Totals;
  preparedBy: { id: number; name: string };
  publishedAt: string | null;
  approvedBy: Person;
  approvedAt: string | null;
  returnedBy: Person;
  returnedAt: string | null;
  returnReason: string;
  updatedAt: string;
}

export interface ReportSummary {
  id: number;
  /** Sheet number shown to people (the Nth sheet made), not the database id. */
  no: number;
  reportDate: string;
  status: Status;
  totals: Totals;
  preparedBy: { id: number; name: string };
  publishedAt: string | null;
  approvedBy: Person;
  approvedAt: string | null;
  returnReason: string;
  updatedAt: string;
}

export interface AuditEvent { id: number; action: string; by: string; at: string; detail: Record<string, unknown> | null }

/** An expense still waiting for the person to remit, as listed across all sheets. */
export interface PendingExpense {
  id: number;
  reportId: number;
  reportDate: string;
  /** The day the money was released (the line's own date, else its sheet's). */
  date: string;
  reportStatus: Status;
  lineNo: number;
  name: string;
  category: ExpenseCategory;
  receiptNo: string;
  amount: string;
}

/** One page of the sheet list. `returned` (encoder) names every sheet the admin sent back, whatever the page. */
export interface ReportPage {
  reports: ReportSummary[];
  total: number;
  /** Money Remit of the approved sheets across the whole filtered list (not just this page). */
  approvedRemit: string;
  returned: { id: number; reportDate: string }[];
}

export interface PendingPage { lines: PendingExpense[]; total: number; totalAmount: string; /** How many are past the liquidation deadline. */ overdue: number }

export interface SlipRow extends SlipRef {
  batchId: number;
  createdAt: string;
  used: boolean;
  usedFor: { reportId: number; reportDate: string; name: string; amount: string; settledAt: string | null } | null;
}
export interface SlipPage { slips: SlipRow[]; total: number }
export interface BatchRow { id: number; count: number; createdAt: string; createdBy: { id: number; name: string }; from: string; to: string; used: number }
export interface BatchPage { batches: BatchRow[]; total: number }
export interface BatchDetail { id: number; count: number; createdAt: string; createdBy?: string; slips: { id: number; number: string }[] }
