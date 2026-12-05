import { toCents } from "./money";
import type { ExpenseLine, IncomeInput, IncomeLine, ReportDto, SavePayload } from "../types";

/** A new expense always starts Pending: the money is out until the person remits. */
export const newExpense = (): ExpenseLine => ({ name: "", category: "OTHER", receiptNo: "", date: "", amount: "", status: "PENDING", returnedAmount: "0.00", returnNote: "", settledAt: null, settledBy: null, slip: null, proofs: [] });
export const newIncome = (): IncomeLine => ({ date: "", name: "", area: "", vehicle: "", paymentType: "CASH", ref: "", amount: "" });

/** A saved "0.00" would look like data; show it as an empty cell instead. */
export const shown = (a: string) => (toCents(a) === 0 ? "" : a);
export const expenseRows = (ls: ExpenseLine[]) => (ls.length ? ls.map((l) => ({ ...l, amount: shown(l.amount) })) : [newExpense()]);

export interface Fields {
  branch: string; timeStart: string; timeEnd: string; otApproved: boolean; otBy: string;
  allowance: string; remarks: string; expenses: ExpenseLine[]; incomes: IncomeLine[];
}

export function buildPayload(f: Fields): SavePayload {
  return {
    branch: f.branch, timeStart: f.timeStart, timeEnd: f.timeEnd, otApproved: f.otApproved,
    otApprovedBy: f.otApproved ? f.otBy : "", allowance: f.allowance || "0", remarks: f.remarks,
    // Status is not sent: it only changes through "Mark done", never by saving the sheet.
    expenses: f.expenses.map((e) => ({ id: e.id, name: e.name, category: e.category, receiptNo: e.receiptNo, date: e.date || undefined, amount: e.amount })),
    // Receipts are attached through their own upload; only the line's id is sent so it keeps them.
    incomes: f.incomes.map((l): IncomeInput => ({ id: l.id, date: l.date || undefined, name: l.name, area: l.area, vehicle: l.vehicle, paymentType: l.paymentType, ref: l.ref, amount: l.amount })),
  };
}

/** The fields as the server last confirmed them, optionally with the unsaved draft typed on top. */
export function seedFields(report: ReportDto, draft: SavePayload | null): Fields {
  const server: Fields = {
    branch: report.branch, timeStart: report.timeStart, timeEnd: report.timeEnd, otApproved: report.otApproved,
    otBy: report.otApprovedBy, allowance: shown(report.allowance), remarks: report.remarks,
    expenses: expenseRows(report.expenses),
    incomes: report.incomes.length ? report.incomes.map((l) => ({ ...l, amount: shown(l.amount) })) : [newIncome()],
  };
  if (!draft) return server;
  const known = new Map(report.expenses.map((l) => [l.id, l]));
  const knownIncomes = new Map(report.incomes.map((l) => [l.id, l]));
  const kept = new Set<number>();
  const expenses: ExpenseLine[] = draft.expenses.map((e) => {
    const srv = e.id !== undefined ? known.get(e.id) : undefined;
    // A Done line is frozen: the server's copy always wins. A line the server no longer has is re-created.
    if (srv && srv.status === "DONE") { kept.add(srv.id!); return { ...srv, amount: shown(srv.amount) }; }
    if (srv) kept.add(srv.id!);
    return { ...(srv ?? newExpense()), id: srv?.id, name: e.name, category: e.category, receiptNo: e.receiptNo, date: e.date ?? srv?.date ?? "", amount: e.amount };
  });
  for (const l of report.expenses) if (l.status === "DONE" && !kept.has(l.id!)) expenses.push({ ...l, amount: shown(l.amount) });
  return {
    branch: draft.branch, timeStart: draft.timeStart, timeEnd: draft.timeEnd, otApproved: draft.otApproved,
    otBy: draft.otApprovedBy, allowance: draft.allowance === "0" ? "" : draft.allowance, remarks: draft.remarks,
    expenses: expenses.length ? expenses : [newExpense()],
    incomes: draft.incomes.length ? draft.incomes.map((l): IncomeLine => { const srv = l.id !== undefined ? knownIncomes.get(l.id) : undefined; return srv ? { ...l, date: l.date ?? srv.date, proofs: srv.proofs } : { ...l, date: l.date ?? "", id: undefined }; }) : [newIncome()],
  };
}

export const isBlankLine = (e: { name: string; amount: string }) => e.name.trim() === "" && toCents(e.amount) === 0;

/** Cards layout: one slip per card, in the order they were started. A slot points at a line in expenses or incomes. */
export type Slot = { kind: "e" | "i"; idx: number };
export const buildDeck = (exps: ExpenseLine[], incs: IncomeLine[]): Slot[] => [
  ...exps.flatMap((e, idx): Slot[] => (e.status === "DONE" || !isBlankLine(e) ? [{ kind: "e", idx }] : [])),
  ...incs.flatMap((l, idx): Slot[] => (!isBlankLine(l) ? [{ kind: "i", idx }] : [])),
];
