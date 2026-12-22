import { toCents } from "./money";
import type { CashInLine, ExpenseLine, IncomeInput, IncomeLine, ReportDto, SavePayload, StartingChoice } from "../types";

/** A new expense always starts Pending: the money is out until the person remits. */
export const newExpense = (): ExpenseLine => ({ name: "", category: "OTHER", receiptNo: "", date: "", amount: "", status: "PENDING", returnedAmount: "0.00", liquidatedAmount: "0.00", returnedExcess: "0.00", returnNote: "", liquidationRemarks: "", settledAt: null, settledBy: null, slip: null, proofs: [] });
export const newCashIn = (): CashInLine => ({ name: "", note: "", amount: "" });
export const newIncome = (): IncomeLine => ({ date: "", name: "", area: "", vehicle: "", paymentType: "CASH", ref: "", slip: "", amount: "", estimated: "", gapNote: "", status: "DONE" });

/** A saved "0.00" would look like data; show it as an empty cell instead. */
export const shown = (a: string) => (toCents(a) === 0 ? "" : a);
export const expenseRows = (ls: ExpenseLine[]) => (ls.length ? ls.map((l) => ({ ...l, amount: shown(l.amount) })) : [newExpense()]);

export interface Fields {
  branch: string; timeStart: string; timeEnd: string; otApproved: boolean; otBy: string;
  allowance: string; startingChoice: StartingChoice | null; startingNote: string; remarks: string; expenses: ExpenseLine[]; incomes: IncomeLine[]; cashIns: CashInLine[];
}

export function buildPayload(f: Fields): SavePayload {
  return {
    branch: f.branch, timeStart: f.timeStart, timeEnd: f.timeEnd, otApproved: f.otApproved,
    otApprovedBy: f.otApproved ? f.otBy : "", allowance: f.allowance || "0", startingChoice: f.startingChoice, startingNote: f.startingChoice === "MANUAL" ? f.startingNote : "", remarks: f.remarks,
    // Status is not sent: it only changes through "Mark done", never by saving the sheet.
    expenses: f.expenses.map((e) => ({ id: e.id, name: e.name, category: e.category, receiptNo: e.receiptNo, date: e.date || undefined, amount: e.amount })),
    // Receipts are attached through their own upload; only the line's id is sent so it keeps them.
    incomes: f.incomes.map((l): IncomeInput => ({ id: l.id, date: l.date || undefined, name: l.name, area: l.area, vehicle: l.vehicle, paymentType: l.paymentType, chequeInRemit: l.paymentType === "CHEQUE" && !!l.chequeInRemit, ref: l.ref, slip: l.slip, amount: l.amount, estimated: l.estimated ?? "", gapNote: l.gapNote ?? "" })),
    cashIns: f.cashIns.map((c) => ({ name: c.name, note: c.note, amount: c.amount })),
  };
}

/** The fields as the server last confirmed them, optionally with the unsaved draft typed on top. */
export function seedFields(report: ReportDto, draft: SavePayload | null): Fields {
  const server: Fields = {
    branch: report.branch, timeStart: report.timeStart, timeEnd: report.timeEnd, otApproved: report.otApproved,
    otBy: report.otApprovedBy, allowance: shown(report.allowance), startingChoice: report.startingChoice, startingNote: report.startingNote, remarks: report.remarks,
    expenses: expenseRows(report.expenses),
    incomes: report.incomes.length ? report.incomes.map((l) => ({ ...l, estimated: l.estimated ?? "", gapNote: l.gapNote ?? "", status: l.status ?? "DONE", amount: shown(l.amount) })) : [newIncome()],
    cashIns: report.cashIns.map((c) => ({ ...c, amount: shown(c.amount) })),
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
    otBy: draft.otApprovedBy, allowance: draft.allowance === "0" ? "" : draft.allowance, startingChoice: draft.startingChoice ?? report.startingChoice, startingNote: draft.startingNote ?? report.startingNote, remarks: draft.remarks,
    expenses: expenses.length ? expenses : [newExpense()],
    cashIns: server.cashIns, // deposits are the admin's records: a draft never holds a newer copy
    incomes: draft.incomes.length ? draft.incomes.map((l): IncomeLine => { const srv = l.id !== undefined ? knownIncomes.get(l.id) : undefined; return srv ? { ...l, ...(srv.status === "DONE" && !!srv.settledAt ? { amount: shown(srv.amount), estimated: srv.estimated ?? "", gapNote: srv.gapNote ?? "" } : {}), status: srv.status, settledAt: srv.settledAt, date: l.date ?? srv.date, proofs: srv.proofs } : { ...l, estimated: l.estimated ?? "", gapNote: l.gapNote ?? "", status: "DONE", date: l.date ?? "", id: undefined }; }) : [newIncome()],
  };
}

/** A sale sent out with an estimate whose money has not been checked yet: it counts for nothing until Mark done. */
export const isPendingIncome = (l: Pick<IncomeLine, "estimated" | "status" | "settledAt">) => (l.estimated ?? "").trim() !== "" && !(l.status === "DONE" && !!l.settledAt);

export const isBlankLine = (e: { name: string; amount: string; estimated?: string }) => e.name.trim() === "" && toCents(e.amount) === 0 && (e.estimated ?? "").trim() === "";

/** Cards layout: one slip per card, in the order they were started. A slot points at a line in expenses, incomes or cash ins; "s" is the single starting cash card. */
export type Slot = { kind: "e" | "i" | "c" | "s"; idx: number };
export const buildDeck = (exps: ExpenseLine[], incs: IncomeLine[], cashIns: CashInLine[] = [], hasStart = false): Slot[] => [
  ...(hasStart ? [{ kind: "s", idx: 0 } as Slot] : []),
  ...exps.flatMap((e, idx): Slot[] => (e.status === "DONE" || !isBlankLine(e) ? [{ kind: "e", idx }] : [])),
  ...incs.flatMap((l, idx): Slot[] => (!isBlankLine(l) ? [{ kind: "i", idx }] : [])),
  ...cashIns.flatMap((c, idx): Slot[] => (!isBlankLine(c) ? [{ kind: "c", idx }] : [])),
];

export type StartMode = "CARRIED" | "PROVISIONAL" | "MANUAL" | "CHOOSE" | "OPEN";
/** What still stops a submit about the starting cash (the server refuses it too), or "". */
export function startProblem(mode: StartMode, note: string): string {
  if (mode === "CHOOSE") return "Choose the starting cash: use the previous remit, or enter a new one.";
  if (mode === "MANUAL" && note.trim().length < 3) return "Say why the starting cash is different from the previous sheet.";
  return "";
}

/** The same rule the server applies (cashCarry.decideStarting), so the slip changes the moment a choice is made. */
export function startMode(from: ReportDto["startingFrom"], choice: StartingChoice | null): StartMode {
  if (!from) return "OPEN";
  if (choice === "MANUAL") return "MANUAL";
  if (choice === "PREVIOUS" && toCents(from.amount) >= 0) return from.approved ? "CARRIED" : "PROVISIONAL";
  return "CHOOSE";
}
