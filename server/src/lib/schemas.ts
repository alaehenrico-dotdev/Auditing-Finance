import { z } from "zod";
import { PAYOUT_SOURCES } from "./reimbursement.js";

/** "1,234.50" -> "1234.50". Whole pesos or up to two decimals; never negative. */
const amount = z
  .string()
  .trim()
  .transform((v) => v.replace(/,/g, ""))
  .pipe(z.string().regex(/^(\d{1,10}(\.\d{1,2})?)?$/, "Amount must be a positive number with at most 2 decimals"))
  .transform((v) => (v === "" ? "0" : v));

/** A real calendar day: "2026-02-31" matches the pattern but would silently roll over to March 3. */
const realDay = (s: string) => {
  const d = new Date(`${s}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
/** A line's own date. Left out, the line takes its sheet's date. */
const lineDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD").refine(realDay, "That date does not exist.").optional();

const text = (max: number) => z.string().trim().max(max);
const time = z.union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:mm")]);

export const expenseLine = z.object({
  /** Present for a line already saved: lets the server keep its Pending/Done state. */
  id: z.number().int().positive().optional(),
  /** Who requested the money. */
  name: text(255),
  category: z.enum(["GAS", "SUPPLIES", "FARE", "FOOD", "ALLOWANCE", "OTHER"]),
  receiptNo: text(60).default(""),
  date: lineDay,
  amount,
});

export const incomeLine = z.object({
  /** Present for a line already saved: lets it keep its receipts when the sheet is saved again. */
  id: z.number().int().positive().optional(),
  /** Who remitted the money. */
  name: text(255),
  area: text(80).default(""),
  vehicle: text(80).default(""),
  paymentType: z.enum(["CASH", "GCASH", "BANK", "CREDIT", "CHEQUE"]),
  /** Only for a cheque: add its amount to the expected Money Remit like cash. Ignored for any other payment type. */
  chequeInRemit: z.boolean().default(false),
  ref: text(60).default(""),
  /** The Pumasok na Pera slip that went out with this sale (for example PN-000123); empty when none. */
  slip: text(20).default(""),
  date: lineDay,
  amount,
  /** What was expected back; empty when the sale was not estimated. */
  estimated: z.union([z.literal(""), amount]).default(""),
  /** Why it differs from the estimate. */
  gapNote: text(191).default(""),
});

export const cashInLine = z.object({
  /** Where the cash came from. */
  name: text(191),
  note: text(191).default(""),
  amount,
});

export const saveBody = z.object({
  branch: text(80).default(""),
  timeStart: time.default(""),
  timeEnd: time.default(""),
  otApproved: z.boolean().default(false),
  otApprovedBy: text(80).default(""),
  allowance: amount.default("0"),
  /** Only meaningful while an earlier sheet is not approved: use its Money Remit, or type a figure and say why. */
  startingChoice: z.enum(["PREVIOUS", "MANUAL"]).nullable().default(null),
  startingNote: text(191).default(""),
  remarks: text(2000).default(""),
  expenses: z.array(expenseLine).max(300),
  incomes: z.array(incomeLine).max(300),
  cashIns: z.array(cashInLine).max(100).default([]),
});
export type SaveBody = z.infer<typeof saveBody>;

/** A flag that arrives as JSON (true) or as a multipart text field ("true"). */
const flag = z.union([z.boolean(), z.enum(["true", "false"]).transform((v) => v === "true")]);

/** Progress on a Pending expense: the total spent so far and the excess already handed back. */
export const liquidateBody = z.object({ amount, returned: amount.optional(), remarks: text(191).default(""), /** What was spent, item by item ("Fare 50.00 · Food 120.00"). */ note: text(191).default("") });

/** What the admin actually received when approving; left out means it matched the expected amount. */
export const approveBody = z.object({ received: amount.optional() });

/** Mark a sale with an estimate done: the money that actually came back, and why it differs from the estimate. */
/** An admin adds money to a published sheet: where it came from, an optional note, and a positive amount. */
/** Made once per withdrawal or deposit by the app, so a repeat of the same one is recognised (`lib/requestKey.ts`). */
const requestKey = z.string().regex(/^[a-f0-9]{32}$/, "Bad request key.").optional();

export const cashInBody = z.object({
  requestKey,
  name: text(191).refine((v) => v.length >= 2, "Say where the money came from."),
  note: text(191).default(""),
  amount: amount.refine((v) => Number(v) > 0, "Enter the amount."),
  /** The shared passcode, the same one that guards withdrawals. */
  passcode: z.string().min(1, "Enter the passcode."),
});

export const incomeDoneBody = z.object({
  amount: amount.refine((v) => Number(v) > 0, "Enter the money that came back."),
  note: text(191).default(""),
});

export const settleBody = z.object({
  done: flag,
  /** The cash advance slip number the money was released against (required when marking Done). */
  slip: z.string().trim().max(20).default(""),
  /** Why it is going back to Pending. */
  reason: z.string().trim().max(1000).default(""),
  /** Sukli: how much of the money the person gave back. */
  returned: amount.default("0"),
  /** What the person spent beyond what was given; the company owes it back. Needs remarks. */
  overspent: amount.default("0"),
  /** Remarks typed while liquidating. */
  remarks: text(191).default(""),
  /** Required when nothing was returned. */
  note: text(191).default(""),
});
/** A real calendar day: "2026-02-31" matches the pattern but would silently roll over to March 3. */
export const isRealDate = (s: string) => {
  const d = new Date(`${s}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
export const createBody = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD").refine(isRealDate, "That date does not exist."),
});
export const reasonBody = z.object({ reason: z.string().trim().min(3, "Please give a reason").max(1000) });
export const changePasswordBody = z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().max(200) });
export const loginBody = z.object({ username: z.string().trim().min(1).max(60), password: z.string().min(1).max(200) });

const isBlank = (l: { name: string; amount: string }) => l.name === "" && Number(l.amount) === 0;

/** Empty lines are scratch rows on the sheet; they are not saved. */
export function dropBlankLines(b: SaveBody): SaveBody {
  return { ...b, expenses: b.expenses.filter((l) => !isBlank(l)), incomes: b.incomes.filter((l) => !isBlank(l) || l.estimated !== ""), cashIns: b.cashIns.filter((l) => !isBlank(l)) };
}

/**
 * What must be true before a sheet can be handed to the admin. Returns human-readable problems.
 * `waiting`: ids of sales not marked Done yet. Their money has not come back, so there is no short or over to explain.
 */
export function publishProblems(b: SaveBody, waiting: number[] = []): string[] {
  const p: string[] = [];
  if (b.expenses.length === 0 && b.incomes.length === 0 && b.cashIns.length === 0) p.push("The sheet is empty.");
  for (const l of b.incomes) {
    if (l.id !== undefined && waiting.includes(l.id)) continue;
    if (l.estimated !== "" && Number(l.estimated) !== Number(l.amount) && l.gapNote.trim().length < 3) {
      p.push(`${l.name || "A sales line"}: the money is ${Number(l.amount) < Number(l.estimated) ? "short" : "over"} the estimate. Say why in the note.`);
    }
  }
  // Missing names or slip numbers are shown to the encoder as warnings but never stop a submit.
  return p;
}

const passcode = z.string().min(4, "The passcode needs at least 4 characters.").max(20, "The passcode can have at most 20 characters.").refine((v) => v === v.trim(), "No spaces at the start or end of the passcode.");
const positive = amount.refine((v) => Number(v) > 0, "Enter an amount above zero.");

/** Take cash out of a sheet's expected Money Remit. The shared passcode is what authorises it. */
export const withdrawBody = z.object({
  requestKey,
  amount: positive, reason: text(191).min(3, "Say what the money is for."), passcode: z.string().min(1, "Enter the passcode."),
  /** Set when the payout pays back an expense the person overspent. */
  expenseLineId: z.number().int().positive().optional(),
  /** Where the money comes from: the drawer (cash off the sheet) or another way that only records the payout. */
  source: z.enum(PAYOUT_SOURCES).default("DRAWER"),
}).refine((b) => b.source === "DRAWER" || b.expenseLineId !== undefined, { message: "Choose the expense this pays back." });
export const voidWithdrawalBody = z.object({ reason: text(191).min(3, "Say why it is being cancelled."), passcode: z.string().min(1, "Enter the passcode.") });

/** Set or change the shared passcode. Allowed with the current passcode, or (admin) with their own account password. */
export const changePasscodeBody = z.object({ newPasscode: passcode, currentPasscode: z.string().optional(), password: z.string().optional() });

/** A week or month to print or export: inclusive dates, at most a year apart. */
const calendarDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-31.").refine((v) => new Date(`${v}T00:00:00.000Z`).toISOString().slice(0, 10) === v, "That date does not exist.");
export const periodRange = z.object({ from: calendarDay, to: calendarDay })
  .refine((b) => b.from <= b.to, { message: "The start date is after the end date." })
  .refine((b) => (Date.parse(b.to) - Date.parse(b.from)) / 86_400_000 < 366, { message: "Choose at most 366 days." });
export const periodPdfBody = periodRange.and(z.object({ preparedBy: z.string().trim().min(1, "Enter the name for Prepared by.").max(60) }));
