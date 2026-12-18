export type Role = "ENCODER" | "ADMIN";
export type Status = "DRAFT" | "PUBLISHED" | "APPROVED" | "RETURNED";
export type PaymentType = "CASH" | "GCASH" | "BANK" | "CHEQUE" | "CREDIT";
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
  /** How much of `amount` is accounted for with spending so far (the whole of it, less sukli, once Done). */
  liquidatedAmount: string;
  /** Excess cash handed back: before the line is Done, and the sukli once it is. */
  returnedExcess: string;
  /** What the person spent beyond what was given; the company owes it (set when the line is Done). */
  owed?: string;
  returnNote: string;
  /** Remarks typed while liquidating. */
  liquidationRemarks: string;
  settledAt: string | null;
  settledBy: Person;
  /** The cash advance slip the money was released against (set when the line is Done). */
  slip?: SlipRef | null;
  /** Receipt photos/PDFs attached when the line was marked Done. */
  proofs?: ProofRef[];
}

export interface FormPrintRow { id: number; copies: number; at: string; by: string }
export interface FormPrintPage { prints: FormPrintRow[]; total: number }

export interface SlipRef { id: number; number: string }
export interface ProofRef { id: number; name: string; mime: string; size: number; /** When it was received, ISO. */ at: string }
/** One sale / money in. `name` is who remitted it. */
export interface IncomeLine {
  /** Set once the line has been saved: it keeps its receipts when the sheet is saved again. */
  id?: number;
  /** The day this sale happened, YYYY-MM-DD. Empty on a new line means the sheet's date. */
  date: string;
  name: string; area: string; vehicle: string; paymentType: PaymentType; ref: string; amount: string;
  /** Cheque only: true when its amount is added to the expected Money Remit like cash. */
  chequeInRemit?: boolean;
  /** What was expected back (a delivery sent out with a slip); "" when the sale was not estimated. */
  estimated: string;
  /** Why the money came back short or over the estimate. */
  gapNote: string;
  /** An estimated sale is PENDING (counts nothing) until Mark done; any other sale is DONE. */
  status: "PENDING" | "DONE";
  settledAt?: string | null;
  /** Photos/PDFs of the payment (for example a GCash screenshot). */
  proofs?: ProofRef[];
  /** The Pumasok na Pera slip that went out with this sale (PN-000123); empty when none. */
  slip: string;
}
/** The part of a sale the browser sends when saving. Receipts go through their own upload call. */
export type IncomeInput = Pick<IncomeLine, "id" | "name" | "area" | "vehicle" | "paymentType" | "chequeInRemit" | "ref" | "slip" | "amount" | "estimated" | "gapNote"> & { date?: string };

/** The part of an expense the browser sends: status is changed only through the settle call. */
export type ExpenseInput = Pick<ExpenseLine, "id" | "name" | "category" | "receiptNo" | "amount"> & { date?: string };

export type StartingChoice = "PREVIOUS" | "MANUAL";
/** The latest earlier sheet that was submitted or approved, and the cash it ends with. */
export interface StartingFrom { date: string; amount: string; approved: boolean }

/** What the browser sends when saving. Totals are never sent: the server computes them. */
export interface SavePayload {
  branch: string;
  timeStart: string;
  timeEnd: string;
  otApproved: boolean;
  otApprovedBy: string;
  allowance: string;
  /** While an earlier sheet is not approved: use its Money Remit, or type a figure (with a reason). Null = not chosen. */
  startingChoice: StartingChoice | null;
  startingNote: string;
  remarks: string;
  expenses: ExpenseInput[];
  incomes: IncomeInput[];
  cashIns: CashInLine[];
}

/** Cash that came in but is not a sale: a float or a top-up. Counts toward the remit, not Total Benta. */
export interface CashInLine {
  name: string; note: string; amount: string;
  /** When and by which admin the deposit was made; null on rows from before this was recorded. */
  at?: string | null; by?: string | null;
}


export interface Totals { totalBenta: string; cashBenta: string; nonCashBenta: string; totalGastos: string; cashIn: string; moneyRemit: string; totalRemitted: string; totalWithdrawn: string }
/** Cash taken out of a sheet's expected Money Remit with the passcode. A cancelled one stays on record. */
export interface Withdrawal { id: number; amount: string; reason: string; by: { id: number; name: string; role: Role }; at: string; voidedAt: string | null; voidedBy: { id: number; name: string } | null; voidReason: string; /** Set when the cash paid back an overspent expense. */ forExpense?: string | null; /** DRAWER = cash taken from the sheet; anything else was paid another way and moved no cash. */ source?: string }
/** What the encoder says when marking an expense Done or putting it back. */
export interface SettleInput {
  done: boolean;
  reason?: string;
  returned?: string;
  /** What the person spent beyond what was given. Needs remarks. */
  overspent?: string;
  note?: string;
  remarks?: string;
  /** Slip number from the printed cash advance slip (required when done). */
  slip?: string;
  /** Receipt photos or PDFs (at least one is needed when done and none are attached yet). */
  files?: File[];
}

export interface ReportDto extends Omit<SavePayload, "expenses" | "incomes"> {
  /** The previous sheet the starting cash is based on; null on the first sheet. */
  startingFrom: StartingFrom | null;
  /** True on the latest approved sheet: cash can still be withdrawn or deposited there (it changes the next day's starting cash). */
  canAdjust: boolean;
  expenses: ExpenseLine[];
  incomes: IncomeLine[];
  id: number;
  /** Sheet number shown to people (the Nth sheet made), not the database id. */
  no: number;
  /** Cash the admin confirmed receiving at approval, how far it is from the expected Money Remit, and the automatic note. Null until approved. */
  withdrawals: Withdrawal[];
  receivedCash: string | null;
  variance: string | null;
  varianceNote: string;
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

export interface AuditEntry { id: number; at: string; by: string; username: string; action: string; entity: string; entityId: number; detail: unknown }
export interface AuditFacets { users: { id: number; name: string }[]; actions: string[] }
export interface FlowRow { id: number; date: string; status: Status; starting: string; cashBenta: string; cashIn: string; gastos: string; sukli: string; withdrawn: string; expected: string; received: string | null; variance: string | null; carryGap: string | null;
  totalBenta: string; nonCashBenta: string; preparedBy: string; approvedBy: string | null; publishedAt: string | null; approvedAt: string | null;
  pending: { count: number; amount: string };
  deposits: { source: string; amount: string; at: string | null; by: string | null }[];
  withdrawals: { amount: string; reason: string; at: string; by: string; voidedAt: string | null; voidReason: string }[];
}
export interface FlowReport {
  rows: FlowRow[];
  totals: { cashBenta: string; cashIn: string; gastos: string; sukli: string; withdrawn: string; variance: string };
  issues: { id: number; date: string; text: string }[];
  exceptions: { id: number; date: string; at: string; text: string }[];
  /** Days in the period with no submitted sheet. */
  missing: string[];
  opening: string;
  closing: string | null;
}
export interface ExportEntry { id: number; kind: "summary" | "lines" | "pdf"; from: string; to: string; fileName: string; rows: number; size: number; at: string; by: string }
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
  /** Spending accounted for so far, and what is left of `amount` to account for. */
  liquidated: string;
  /** Excess cash already handed back. */
  returnedExcess: string;
  balance: string;
  /** Sheet number as printed, the items spent so far ("Fare 50.00 · Food 120.00"), photos attached, and who last saved progress. */
  sheetNo: number;
  note: string;
  remarks: string;
  receipts: number;
  progressAt: string | null;
  progressBy: string | null;
}

/** One page of the sheet list. `returned` (encoder) names every sheet the admin sent back, whatever the page. */
export interface ReportPage {
  reports: ReportSummary[];
  total: number;
  /** Money Remit of the approved sheets across the whole filtered list (not just this page). */
  approvedRemit: string;
  returned: { id: number; reportDate: string }[];
}

/** An expense where the person spent more than they were given and is not yet paid back in full. */
export interface OwedLine { id: number; reportId: number; reportDate: string; name: string; owed: string; paid: string; balance: string }
export interface OwedPage { lines: OwedLine[]; total: number; totalOwed: string }

export interface PendingPage { lines: PendingExpense[]; total: number; totalAmount: string; /** How many are past the liquidation deadline. */ overdue: number }

export interface SlipRow extends SlipRef {
  batchId: number;
  createdAt: string;
  used: boolean;
  usedFor: { reportId: number; reportDate: string; name: string; amount: string; settledAt: string | null } | null;
}
export interface SlipPage { slips: SlipRow[]; total: number }
export interface BatchRow { id: number; count: number; createdAt: string; createdBy: { id: number; name: string }; from: string; to: string; used: number; printCount: number; printedAt: string | null; printedBy: string | null }
export interface BatchPage { batches: BatchRow[]; total: number }
export interface BatchDetail { id: number; kind: "CASH_ADVANCE" | "PUMASOK"; count: number; createdAt: string; createdBy?: string; slips: { id: number; number: string }[]; used?: number; printCount?: number; printedAt?: string | null; printedBy?: string | null }

/** Everything on the admin dashboard (GET /api/dashboard). Money is a "0.00" string. */
export interface DashboardData {
  range: { from: string; to: string; days: number };
  sheets: { total: number; waiting: number; approved: number; returned: number; oldestWaiting: string | null };
  money: { totalBenta: string; cashBenta: string; nonCashBenta: string; totalGastos: string; cashIn: string; sukli: string; expectedRemit: string; receivedRemit: string; variance: string; net: string };
  variances: { id: number; date: string; expected: string; received: string; variance: string }[];
  daily: { id: number; date: string; status: string; benta: string; gastos: string; remit: string; net: string }[];
  waiting: { id: number; date: string; by: string; publishedAt: string | null; remit: string }[];
  cashAdvances: { share: { spent: number; returned: number; out: number }; open: number; overdue: number; given: string; liquidated: string; returnedExcess: string; outstanding: string; people: { name: string; count: number; given: string; outstanding: string; overdue: number }[] };
  expensesByCategory: { category: ExpenseCategory; count: number; amount: string }[];
  salesByPayment: { type: PaymentType; count: number; amount: string }[];
  salesByRoute: { name: string; count: number; amount: string }[];
  checks: { doneWithoutReceipt: number; nonCashSalesWithoutProof: number; varianceSheets: number; nonCashShare: number };
  slips: { total: number; used: number; open: number };
  activity: { id: number; action: string; by: string; at: string; reportId: number | null; reportDate: string | null }[];
}

export interface StorageUsage { database: number; receipts: number; backups: number; total: number }
export interface BackupFile { name: string; kind: "manual" | "auto" | "pre-deploy" | "pre-restore"; scope: "full" | "no-accounts"; withReceipts: boolean; size: number; createdAt: string }
export interface BackupStatus {
  autoOn: boolean;
  newestAuto: string | null;
  overdue: boolean;
  offsiteOn: boolean;
  last: { at: string; kind: BackupFile["kind"]; ok: boolean; error: string | null; offsite: "off" | "ok" | "failed" } | null;
}
export interface RestoreResult { counts: Record<string, number>; safetyBackup: string; fromOlderVersion: string | null; restoredReceipts: number; missingReceipts: number }

export interface DeviceSession { id: string; device: string; ip: string | null; createdAt: string; lastSeenAt: string; current: boolean }

export interface ReimbursementPayout { id: number; amount: string; source: string; reason: string; by: string; at: string; voided: boolean; voidReason: string }
export interface ReimbursementRow extends OwedLine { payouts: ReimbursementPayout[] }
export interface ReimbursementPage { lines: ReimbursementRow[]; total: number; totalOwed: string; totalPaid: string }
