import { useEffect, useMemo, useRef, useState } from "react";
import { Icon, type IconName } from "./Icon";
import {
  EXPENSE_CATEGORIES,
  PAYMENT_TYPES,
  computeSheet,
  formatPeso,
  toCents,
  cleanAmount,
} from "./lib/money";
import { ReceiptAttach, ReceiptButtons, Receipts } from "./Receipts";
import { SlipInput } from "./SlipInput";
import { Pager } from "./Pager";
import { RowPeek } from "./RowPeek";
import { TimeField } from "./TimeField";
import { useLayout } from "./lib/layout";
import { useLocalPage } from "./hooks/useLocalPage";
import { useAvailableSlips } from "./hooks/useAvailableSlips";
import { parseSlip, slipState } from "./lib/slips";
import { SettleDialog } from "./SettleDialog";
import { SETTLE_ENABLED } from "./lib/features";
import { CATEGORY_LABEL, PAYMENT_LABEL } from "./lib/labels";
import { PrintSheet } from "./PrintSheet";
import { useDialog } from "./Dialogs";
import { useAuth } from "./auth";
import { clearDraft, loadDraft, saveDraft } from "./lib/draftStore";
import { useAutosave, type RunResult } from "./lib/useAutosave";
import type { ExpenseCategory, ExpenseLine, IncomeInput, IncomeLine, PaymentType, ReportDto, SavePayload, SettleInput } from "./types";
import "./finance-report.css";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** A new expense always starts Pending: the money is out until the person remits. */
const newExpense = (): ExpenseLine => ({ name: "", category: "OTHER", receiptNo: "", date: "", amount: "", status: "PENDING", returnedAmount: "0.00", returnNote: "", settledAt: null, settledBy: null, slip: null, proofs: [] });
const newIncome = (): IncomeLine => ({ date: "", name: "", area: "", vehicle: "", paymentType: "CASH", ref: "", amount: "" });

/** A saved "0.00" would look like data; show it as an empty cell instead. */
const shown = (a: string) => (toCents(a) === 0 ? "" : a);
const money = (c: number) => `₱ ${formatPeso(c)}`;
/** A date field can hold half-typed or out-of-range text; only a complete YYYY-MM-DD is kept (empty means the sheet's date). */
const dayValue = (v: string) => (/^d{4}-d{2}-d{2}$/.test(v) ? v : "");
const shortDate = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
const longDate = (iso: string) =>
  new Date(iso + "T00:00:00").toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" });
const expenseRows = (ls: ExpenseLine[]) => (ls.length ? ls.map((l) => ({ ...l, amount: shown(l.amount) })) : [newExpense()]);

interface Fields {
  branch: string; timeStart: string; timeEnd: string; otApproved: boolean; otBy: string;
  allowance: string; remarks: string; expenses: ExpenseLine[]; incomes: IncomeLine[];
}

function buildPayload(f: Fields): SavePayload {
  return {
    branch: f.branch, timeStart: f.timeStart, timeEnd: f.timeEnd, otApproved: f.otApproved,
    otApprovedBy: f.otApproved ? f.otBy : "", allowance: f.allowance || "0", remarks: f.remarks,
    // Status is not sent: it only changes through "Mark done", never by saving the sheet.
    expenses: f.expenses.map((e) => ({ id: e.id, name: e.name, category: e.category, receiptNo: e.receiptNo, date: e.date || undefined, amount: e.amount })),
    // Receipts are attached through their own upload; only the line's id is sent so it keeps them.
    incomes: f.incomes.map((l): IncomeInput => ({ id: l.id, date: l.date || undefined, name: l.name, area: l.area, vehicle: l.vehicle, paymentType: l.paymentType, ref: l.ref, amount: l.amount })),
  };
}

/** What the autosave tells the page: the server's copy, or why nothing was saved. */
export type AutosaveReply = { ok: true; report: ReportDto } | { ok: false; offline?: boolean; message?: string };

interface Props {
  report: ReportDto;
  readOnly: boolean;
  busy: boolean;
  /** Problems the server gave when publishing was refused. */
  problems: string[];
  /** Saves quietly in the background; never shows banners. */
  onAutosave: (p: SavePayload) => Promise<AutosaveReply>;
  /** Saves, then publishes. Resolves to the published report, or null if the server refused. */
  onPublish: (p: SavePayload) => Promise<ReportDto | null>;
  /** Present only for people allowed to mark expenses Done (the encoder). */
  onSettle?: (lineId: number, input: SettleInput) => Promise<ExpenseLine | null>;
  /** Present only while the encoder can still add receipts to sales lines. Resolves to the updated line. */
  onAttach?: (lineId: number, files: File[]) => Promise<IncomeLine | null>;
  onHistory?: () => void;
  /** Shown at the left of the top row, beside the Checks. */
  back?: React.ReactNode;
}

/** The fields as the server last confirmed them, optionally with the unsaved draft typed on top. */
function seedFields(report: ReportDto, draft: SavePayload | null): Fields {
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

const isBlankLine = (e: { name: string; amount: string }) => e.name.trim() === "" && toCents(e.amount) === 0;

/** Cards layout: one slip per card, in the order they were started. A slot points at a line in expenses or incomes. */
type Slot = { kind: "e" | "i"; idx: number };
const buildDeck = (exps: ExpenseLine[], incs: IncomeLine[]): Slot[] => [
  ...exps.flatMap((e, idx): Slot[] => (e.status === "DONE" || !isBlankLine(e) ? [{ kind: "e", idx }] : [])),
  ...incs.flatMap((l, idx): Slot[] => (!isBlankLine(l) ? [{ kind: "i", idx }] : [])),
];

export function FinanceReport({ report, readOnly, busy, problems, onAutosave, onPublish, onSettle, onAttach, onHistory, back }: Props) {
  const { user } = useAuth();
  const dialog = useDialog();
  const slips = useAvailableSlips(!readOnly);
  const uid = user?.id ?? 0;
  // Anything typed earlier and never confirmed by the server (tab closed, no internet) comes back.
  const [found] = useState(() => (readOnly ? null : loadDraft(uid, report.id)));
  // Whether the sheet moved on since the draft was typed is judged once, as loaded, not after later saves.
  const [draft, setDraft] = useState(() => (found ? { at: found.at, stale: found.base !== report.updatedAt } : null));
  const [init] = useState(() => seedFields(report, found?.payload ?? null));
  const [branch, setBranch] = useState(init.branch);
  const [timeStart, setTimeStart] = useState(init.timeStart);
  const [timeEnd, setTimeEnd] = useState(init.timeEnd);
  const [otApproved, setOtApproved] = useState(init.otApproved);
  const [otBy, setOtBy] = useState(init.otBy);
  const [allowance, setAllowance] = useState(init.allowance);
  const [remarks, setRemarks] = useState(init.remarks);
  const [expenses, setExpenses] = useState<ExpenseLine[]>(init.expenses);
  const [incomes, setIncomes] = useState<IncomeLine[]>(init.incomes);
  const [deckRaw, setDeck] = useState<Slot[]>(() => buildDeck(init.expenses, init.incomes));
  /** A card can only point at a line that exists (a line removed in the Classic layout must never crash the Cards one). */
  const deck = useMemo(
    () => deckRaw.filter((d) => d.idx < (d.kind === "e" ? expenses.length : incomes.length)),
    [deckRaw, expenses.length, incomes.length],
  );
  /** Mark done / sukli is parked (lib/features.ts). A sheet that already has Done lines still shows them, so no figure is hidden. */
  const hasDone = expenses.some((l) => l.status === "DONE");
  const showStatus = SETTLE_ENABLED || hasDone;
  const canMarkDone = SETTLE_ENABLED && !!onSettle;
  /** Which card is in front. deck.length is the "Nagastos? / Pumasok?" card that starts a new slip. */
  const [pos, setPos] = useState(0);

  const fields: Fields = { branch, timeStart, timeEnd, otApproved, otBy, allowance, remarks, expenses, incomes };
  const payload = buildPayload(fields);

  // "Dirty" = differs from what the server last confirmed. The server's version starts as the sheet as loaded.
  const lastSaved = useRef(JSON.stringify(buildPayload(seedFields(report, null))));
  const snapshot = JSON.stringify(payload);
  const dirty = !readOnly && snapshot !== lastSaved.current;
  const payloadRef = useRef(payload);
  payloadRef.current = payload;
  const baseRef = useRef(report.updatedAt);
  useEffect(() => { baseRef.current = report.updatedAt; }, [report.updatedAt]);

  // Every keystroke is copied to this device at once; the copy is removed when the server has the same thing.
  useEffect(() => {
    if (readOnly) return;
    if (dirty) saveDraft(uid, report.id, payload, baseRef.current);
    else clearDraft(uid, report.id);
  }, [snapshot, dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The server answered a background save: give the new lines their ids so they can be marked Done. */
  const runSave = async (): Promise<RunResult> => {
    const sent = payloadRef.current;
    const r = await onAutosave(sent);
    if (!r.ok) return r;
    const saved = r.report.expenses;
    const withIds = sent.expenses.map((e) => ({ ...e }));
    Array.from(sent.expenses.keys()).filter((i) => !isBlankLine(sent.expenses[i])).forEach((i, k) => { if (saved[k]) withIds[i].id = saved[k].id; });
    const savedInc = r.report.incomes;
    const incWithIds = sent.incomes.map((l) => ({ ...l }));
    Array.from(sent.incomes.keys()).filter((i) => !isBlankLine(sent.incomes[i])).forEach((i, k) => { if (savedInc[k]) incWithIds[i].id = savedInc[k].id; });
    lastSaved.current = JSON.stringify({ ...sent, expenses: withIds, incomes: incWithIds });
    baseRef.current = r.report.updatedAt;
    setExpenses((prev) => prev.map((row, i) => {
      const was = sent.expenses[i];
      const id = withIds[i]?.id;
      return row.id === undefined && was && id !== undefined && row.name === was.name && row.amount === was.amount ? { ...row, id } : row;
    }));
    setIncomes((prev) => prev.map((row, i) => {
      const was = sent.incomes[i];
      const id = incWithIds[i]?.id;
      return row.id === undefined && was && id !== undefined && row.name === was.name && row.amount === was.amount ? { ...row, id, proofs: savedInc.find((x) => x.id === id)?.proofs } : row;
    }));
    return { ok: true };
  };
  useEffect(() => { if (!dirty && draft) setDraft(null); }, [dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  const auto = useAutosave({ enabled: !readOnly, dirty, snapshot, run: runSave });

  const useServerVersion = () => {
    const f = seedFields(report, null);
    setBranch(f.branch); setTimeStart(f.timeStart); setTimeEnd(f.timeEnd); setOtApproved(f.otApproved); setOtBy(f.otBy);
    setAllowance(f.allowance); setRemarks(f.remarks); setExpenses(f.expenses); setIncomes(f.incomes);
    setDeck(buildDeck(f.expenses, f.incomes)); setPos(0);
    clearDraft(uid, report.id);
    setDraft(null);
  };

  const day = DAYS[new Date(report.reportDate + "T00:00:00").getDay()];
  const t = useMemo(
    () => computeSheet({
      incomes: incomes.map((l) => ({ payment: l.paymentType, amount: l.amount })),
      expenses: expenses.map((l) => ({ category: l.category, amount: l.amount })),
      allowance,
      returned: expenses.filter((l) => l.status === "DONE").map((l) => ({ amount: l.returnedAmount })),
    }),
    [incomes, expenses, allowance],
  );
  const pendingCents = expenses.filter((l) => l.status === "PENDING").reduce((a, l) => a + toCents(l.amount), 0);
  const doneCents = expenses.filter((l) => l.status === "DONE").reduce((a, l) => a + toCents(l.amount), 0);
  const pendingCount = expenses.filter((l) => l.status === "PENDING" && toCents(l.amount) !== 0).length;

  const patch = <T,>(set: React.Dispatch<React.SetStateAction<T[]>>, i: number, p: Partial<T>) =>
    set((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...p } : r)));

  // One line at a time: add on demand, then jump the cursor to the new line's name.
  const pendingFocus = useRef<string | null>(null);
  useEffect(() => {
    if (!pendingFocus.current) return;
    document.querySelector<HTMLElement>(`[aria-label="${pendingFocus.current}"]`)?.focus();
    pendingFocus.current = null;
  });
  const expPage = useLocalPage(expenses.length);
  const incPage = useLocalPage(incomes.length);
  const doneLines = expenses.filter((l) => l.status === "DONE");
  const remPage = useLocalPage(doneLines.length);
  const addExpense = () => {
    expPage.goLast();
    pendingFocus.current = `Expense ${expenses.length + 1} name`;
    setExpenses((p) => [...p, newExpense()]);
  };
  const addIncome = () => {
    incPage.goLast();
    pendingFocus.current = `Sale ${incomes.length + 1} name`;
    setIncomes((p) => [...p, newIncome()]);
  };
  /** Enter in the last line's amount starts the next line, like a spreadsheet. */
  const enterAdds = (isLast: boolean, amount: string, add: () => void) => (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && isLast && toCents(amount) !== 0) { e.preventDefault(); add(); }
  };
  const removeRow = async <T extends { name: string; amount: string }>(
    set: React.Dispatch<React.SetStateAction<T[]>>, list: T[], make: () => T, i: number,
  ) => {
    const r = list[i];
    if ((r.name.trim() || toCents(r.amount) !== 0) && !(await dialog.confirm({
      title: `Remove line ${i + 1}?`, message: r.name.trim() ? `${r.name.trim()} will be taken off this sheet.` : "This line will be taken off this sheet.",
      confirmLabel: "Remove", danger: true, icon: "x",
    }))) return;
    set((prev) => (prev.length <= 1 ? [make()] : prev.filter((_, idx) => idx !== i)));
  };

  const expNoName = expenses.filter((r) => toCents(r.amount) !== 0 && !r.name.trim()).length;
  const incNoName = incomes.filter((r) => toCents(r.amount) !== 0 && !r.name.trim()).length;
  const expNoSlip = expenses.filter((r) => toCents(r.amount) !== 0 && !r.receiptNo.trim()).length;
  const expLines = expenses.filter((r) => toCents(r.amount) !== 0).length;

  const issues: string[] = [];
  if (!timeStart || !timeEnd) issues.push("Time start / end is missing.");
  if (otApproved && !otBy.trim()) issues.push("OT is marked approved but nobody is named.");
  if (expNoName) issues.push(`${expNoName} expense line(s) have an amount but no name.`);
  if (incNoName) issues.push(`${incNoName} sales line(s) have an amount but no name.`);
  if (expNoSlip) issues.push(`${expNoSlip} expense line(s) have no slip number.`);

  const publish = async () => {
    const go = await dialog.confirm({
      title: "Publish to the admin?",
      message: "You will not be able to edit the sheet unless the admin returns it.",
      details: issues.length ? [`${issues.length} problem(s) are listed under Checks:`, ...issues] : undefined,
      confirmLabel: issues.length ? "Publish anyway" : "Publish",
      icon: "send",
    });
    if (!go) return;
    if (!(await auto.flush())) {
      await dialog.alert({
        title: auto.online ? "Not published" : "You are offline",
        message: auto.online ? "The sheet could not be saved yet, so it was not published. Check the message at the top." : "Your entries are kept on this device. Publish once the connection is back.",
        icon: "x", danger: true,
      });
      return;
    }
    await onPublish(payloadRef.current);
  };

  const [settling, setSettling] = useState<number | null>(null);
  const apply = async (line: ExpenseLine, input: SettleInput) => {
    if (!line.id || !onSettle) return;
    setSettling(null);
    const updated = await onSettle(line.id, input);
    slips.reload(); // a slip was just used or freed
    if (updated) setExpenses((prev) => prev.map((r) => (r.id === updated.id ? { ...r, status: updated.status, returnedAmount: updated.returnedAmount, returnNote: updated.returnNote, settledAt: updated.settledAt, settledBy: updated.settledBy, slip: updated.slip, proofs: updated.proofs } : r)));
  };
  /** Done opens the sukli dialog; putting a line back needs a reason. */
  const settle = async (i: number, done: boolean) => {
    const line = expenses[i];
    if (!line.id || !onSettle) return;
    if (done) return setSettling(i);
    const reason = await dialog.ask({
      title: "Put back to Pending?", message: `${line.name || "This line"} goes back to Pending and its sukli is cleared. This is recorded in the history.`,
      label: "Reason (required)", minLength: 3, confirmLabel: "Put back", icon: "undo",
    });
    if (reason) void apply(line, { done: false, reason });
  };
  /** Receipts on a sales line (photo or PDF of the payment). The line has to be saved first so it has an id. */
  const attachReceipt = async (i: number, files: File[]) => {
    const line = incomes[i];
    if (!line.id || !onAttach) return;
    if (files.length > 2 || files.some((f) => f.size > 5 * 1024 * 1024)) {
      await dialog.alert({ title: "Cannot attach", message: "Choose up to 2 files at a time, each 5 MB or smaller (JPG, PNG, WebP or PDF).", icon: "x", danger: true });
      return;
    }
    const updated = await onAttach(line.id, files);
    if (updated) setIncomes((prev) => prev.map((r) => (r.id === updated.id ? { ...r, proofs: updated.proofs } : r)));
  };
  const incomeReceipt = (r: IncomeLine, i: number, compact: boolean) => (
    <ReceiptAttach proofs={r.proofs ?? []} compact={compact} label={`Sale ${i + 1}`} busy={busy}
      onFiles={onAttach ? (f) => void attachReceipt(i, f) : undefined}
      ready={!!r.id && !dirty} notReadyReason={toCents(r.amount) === 0 && !r.name.trim() ? "Fill in the line first" : "Saving first…"} />
  );
  /** Slips already typed on the other lines of this sheet: not offered again, and flagged if typed twice. */
  const takenBy = (i: number): ReadonlySet<number> =>
    new Set(expenses.flatMap((e, j) => { const n = j === i ? null : parseSlip(e.receiptNo); return n === null ? [] : [n]; }));

  const allProblems = problems.length ? problems : issues;

  /** Print or save as PDF. The file name the browser suggests is the sheet's date. */
  const printSheet = async () => {
    // Save what is on screen first, so the paper and the stored sheet say the same thing. Offline, the print still goes ahead.
    if (!readOnly && (dirty || auto.state === "saving")) await auto.flush();
    const prev = document.title;
    document.title = `Finance Report ${report.reportDate}`;
    const restore = () => { document.title = prev; window.removeEventListener("afterprint", restore); };
    window.addEventListener("afterprint", restore);
    window.print();
  };
  const layout = useLayout();
  useEffect(() => {
    if (layout !== "cards") return;
    setDeck(buildDeck(expenses, incomes));
    setPos(0);
  }, [layout]); // eslint-disable-line react-hooks/exhaustive-deps

  const expensesCard = (
    <section className="card">
      <h2>Nagastos <small>expenses: money released, pending until the person remits</small></h2>
      <div className="scroll">
        <table className="ledger wide">
          <colgroup>
            <col className="c-no" /><col className="c-date" /><col /><col className="c-cat" /><col className="c-ref" /><col className="c-amt" />{showStatus && <col className="c-status" />}<col className="c-x" />
          </colgroup>
          <thead>
            <tr><th className="ctr">#</th><th title="The day the money was released (the sheet's date)">Date</th><th>Name</th><th>Category</th><th title="Approval slip number, for example SL-000123">Slip #</th><th className="num">Amount</th>{showStatus && <th className="ctr">Status</th>}<th className="no-print" /></tr>
          </thead>
          <tbody>
            {expenses.slice(expPage.start, expPage.end).map((r, j) => {
              const i = expPage.start + j;
              const warn = toCents(r.amount) !== 0 && !r.name.trim();
              const locked = readOnly || r.status === "DONE";
              return (
                <tr key={r.id ?? `new-${i}`} className={`${warn ? "warn" : ""} ${r.status === "DONE" ? "settled" : showStatus && toCents(r.amount) !== 0 ? "awaiting" : ""}`}
                  title={r.status === "DONE" ? (r.settledAt ? `Done. Remitted; marked done by ${r.settledBy?.name ?? "?"} on ${new Date(r.settledAt).toLocaleString("en-PH")}` : "Done") : toCents(r.amount) !== 0 ? "Pending: waiting for the person to remit" : undefined}>
                  <td className="no">{i + 1}</td>
                  <td className="date-cell"><input type="date" min="2000-01-01" max="2100-12-31" className="date-input" value={r.date || report.reportDate} disabled={locked} onChange={(e) => patch(setExpenses, i, { date: dayValue(e.target.value) })} aria-label={`Expense ${i + 1} date`} title={r.settledAt ? `Remitted ${new Date(r.settledAt).toLocaleDateString("en-PH", { dateStyle: "medium" })}` : "The day this expense happened"} /></td>
                  <td><input value={r.name} disabled={locked} onChange={(e) => patch(setExpenses, i, { name: e.target.value })} aria-label={`Expense ${i + 1} name`} /></td>
                  <td>
                    <select value={r.category} disabled={locked} onChange={(e) => patch(setExpenses, i, { category: e.target.value as ExpenseCategory })} aria-label={`Expense ${i + 1} category`}>
                      {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
                    </select>
                  </td>
                  <td><SlipInput value={r.status === "DONE" && r.slip ? r.slip.number : r.receiptNo} disabled={locked} available={slips.available} taken={takenBy(i)} label={`Expense ${i + 1} slip number`} onChange={(v) => patch(setExpenses, i, { receiptNo: v })} /></td>
                  <td><input className="num" inputMode="decimal" value={r.amount} disabled={locked} onChange={(e) => patch(setExpenses, i, { amount: cleanAmount(e.target.value) })} aria-label={`Expense ${i + 1} amount`} onKeyDown={enterAdds(i === expenses.length - 1, r.amount, addExpense)} /></td>
                  {showStatus && <td className="status-cell">
                    <span className="sr-only">{r.status === "DONE" ? "Done" : "Pending"}</span>
                    {r.status === "DONE" && <Receipts line={r} />}
                    {canMarkDone && r.status === "PENDING" && toCents(r.amount) !== 0 && (
                      <button className="mini no-print" disabled={busy || dirty || !r.id} title={!r.id || dirty ? "Saving first…" : "They have remitted"} onClick={() => settle(i, true)} aria-label={`Mark expense ${i + 1} done`}><Icon name="check" /><span className="btn-text">Mark done</span></button>
                    )}
                    {onSettle && r.id && r.status === "DONE" && (
                      <button className="mini link no-print" disabled={busy} onClick={() => settle(i, false)} title="Put back to pending" aria-label={`Put expense ${i + 1} back to pending`}><Icon name="undo" /><span className="btn-text">Undo</span></button>
                    )}
                  </td>}
                  <td className="x no-print">{!locked && <button className="rm" title="Remove line" aria-label={`Remove expense ${i + 1}`} onClick={() => removeRow(setExpenses, expenses, newExpense, i)}><Icon name="x" /></button>}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr><td colSpan={5}>Total Gastos</td><td className="num">{money(t.totalGastos)}</td>{showStatus ? <td colSpan={2} className="pending-sum" title={`Done ${money(doneCents)}`}>Pending {money(pendingCents)}</td> : <td className="no-print" />}</tr>
          </tfoot>
        </table>
      </div>
      <Pager page={expPage.page} pageSize={expPage.pageSize} total={expenses.length} onPage={expPage.goToPage} onPageSize={expPage.setPageSize} />
      <div className="ledger-foot no-print">
        {!readOnly ? <button className="ghost" onClick={addExpense}><Icon name="plus" />Add expense</button> : <span />}
        <span>{expenses.length} line(s){showStatus && pendingCount > 0 ? ` · ${pendingCount} pending` : ""}</span>
      </div>
    </section>
  );
  const incomesCard = (
    <section className="card">
      <h2>Pumasok na Pera <small>sales / money in</small></h2>
      <div className="scroll">
        <table className="ledger wider">
          <colgroup>
            <col className="c-no" /><col className="c-date" /><col /><col className="c-area" /><col className="c-vehicle" /><col className="c-pay" /><col className="c-refr" /><col className="c-amt" /><col className="c-x" />
          </colgroup>
          <thead>
            <tr><th className="ctr">#</th><th title="The day this sale happened">Date</th><th>Name</th><th>Area</th><th>Vehicle</th><th>Payment</th><th title="Reference number (GCash, bank, etc.)">Ref #</th><th className="num">Amount</th><th className="no-print" /></tr>
          </thead>
          <tbody>
            {incomes.slice(incPage.start, incPage.end).map((r, j) => {
              const i = incPage.start + j;
              const warn = toCents(r.amount) !== 0 && !r.name.trim();
              return (
                <tr key={i} className={`${warn ? "warn" : ""} ${r.paymentType !== "CASH" ? "noncash" : ""}`}>
                  <td className="no">{i + 1}</td>
                  <td className="date-cell"><input type="date" min="2000-01-01" max="2100-12-31" className="date-input" value={r.date || report.reportDate} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { date: dayValue(e.target.value) })} aria-label={`Sale ${i + 1} date`} /></td>
                  <td><input value={r.name} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { name: e.target.value })} aria-label={`Sale ${i + 1} name`} /></td>
                  <td><input value={r.area} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { area: e.target.value })} aria-label={`Sale ${i + 1} area`} /></td>
                  <td><input value={r.vehicle} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { vehicle: e.target.value })} aria-label={`Sale ${i + 1} vehicle`} /></td>
                  <td>
                    <select value={r.paymentType} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { paymentType: e.target.value as PaymentType })} aria-label={`Sale ${i + 1} payment type`}>
                      {PAYMENT_TYPES.map((p) => <option key={p} value={p}>{PAYMENT_LABEL[p]}</option>)}
                    </select>
                  </td>
                  <td><div className="ref-cell"><input value={r.ref} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { ref: e.target.value })} aria-label={`Sale ${i + 1} reference`} />{incomeReceipt(r, i, true)}</div></td>
                  <td><input className="num" inputMode="decimal" value={r.amount} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { amount: cleanAmount(e.target.value) })} aria-label={`Sale ${i + 1} amount`} onKeyDown={enterAdds(i === incomes.length - 1, r.amount, addIncome)} /></td>
                  <td className="x no-print">{!readOnly && <button className="rm" title="Remove line" aria-label={`Remove sale ${i + 1}`} onClick={() => removeRow(setIncomes, incomes, newIncome, i)}><Icon name="x" /></button>}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr><td colSpan={7}>Total Benta</td><td className="num">{money(t.totalBenta)}</td><td className="no-print" /></tr>
          </tfoot>
        </table>
      </div>
      <Pager page={incPage.page} pageSize={incPage.pageSize} total={incomes.length} onPage={incPage.goToPage} onPageSize={incPage.setPageSize} />
      <div className="ledger-foot no-print">
        {!readOnly ? <button className="ghost" onClick={addIncome}><Icon name="plus" />Add sale</button> : <span />}
        <span>{incomes.length} line(s)</span>
      </div>
    </section>
  );
  /** Cards layout: a stack of slips like a carousel. The front card is edited; "Next slip" brings the next one forward. */
  const cur = Math.min(pos, deck.length);
  const onChooser = cur === deck.length;
  const lineReady = (r: { name: string; amount: string }) => r.name.trim() !== "" && toCents(r.amount) !== 0;
  /** A Nagastos card is complete with a name, an amount and a slip number that is not known to be wrong. */
  const expenseReady = (r: ExpenseLine, i: number) => {
    const st = slipState(r.receiptNo, slips.available?.set ?? null, takenBy(i));
    return lineReady(r) && r.receiptNo.trim() !== "" && st !== "invalid" && st !== "unavailable" && st !== "duplicate";
  };
  const KIND_NAME = { e: "Nagastos", i: "Pumasok" } as const;
  const goNext = () => setPos(Math.min(cur + 1, deck.length));
  const goBack = () => setPos(Math.max(0, cur - 1));
  /** A type was chosen: reuse an unused blank line of that type, or start a new one, and bring its card forward. */
  const choose = (kind: "e" | "i") => {
    const list: { name: string; amount: string; status?: string }[] = kind === "e" ? expenses : incomes;
    const used = new Set(deck.filter((d) => d.kind === kind).map((d) => d.idx));
    let idx = list.findIndex((l, i) => !used.has(i) && isBlankLine(l) && l.status !== "DONE");
    if (idx < 0) {
      idx = list.length;
      if (kind === "e") setExpenses((p) => [...p, newExpense()]); else setIncomes((p) => [...p, newIncome()]);
    }
    pendingFocus.current = kind === "e" ? `Expense ${idx + 1} name` : `Sale ${idx + 1} name`;
    setDeck((d) => [...d, { kind, idx }]);
    setPos(deck.length);
  };
  const removeSlot = async (p: number) => {
    const { kind, idx } = deck[p];
    const r = kind === "e" ? expenses[idx] : incomes[idx];
    if ((r.name.trim() || toCents(r.amount) !== 0) && !(await dialog.confirm({
      title: "Remove this slip?", message: r.name.trim() ? `${r.name.trim()} will be taken off this sheet.` : "This slip will be taken off this sheet.",
      confirmLabel: "Remove", danger: true, icon: "x",
    }))) return;
    if (kind === "e") setExpenses((prev) => (prev.length <= 1 ? [newExpense()] : prev.filter((_, n) => n !== idx)));
    else setIncomes((prev) => (prev.length <= 1 ? [newIncome()] : prev.filter((_, n) => n !== idx)));
    setDeck((d) => d.filter((_, n) => n !== p).map((x) => (x.kind === kind && x.idx > idx ? { ...x, idx: x.idx - 1 } : x)));
    setPos(Math.min(p, deck.length - 1));
  };
  const slipHead = (title: string, no: React.ReactNode, noLabel = "No.") => (
    <header>
      <img src="/alaeh-logo.png" alt="" />
      <div><strong>{title}</strong><small>Ala Eh Product Ventures</small></div>
      <div className="slip-no"><small>{noLabel}</small>{no}</div>
    </header>
  );
  const slipNav = (ready: boolean, p: number, remove?: () => void) => (
    <div className="req-nav no-print">
      <button className="ghost dark mini" disabled={p === 0} onClick={goBack}><Icon name="back" />Back</button>
      <span className="muted">Card {p + 1} of {deck.length}</span>
      {remove && <button className="rm" title="Remove this slip" aria-label={`Remove card ${p + 1}`} onClick={remove}><Icon name="x" /></button>}
      {!(readOnly && p === deck.length - 1) && (
        <button className="req-ok" disabled={!ready} title={ready ? "Done with this slip: bring the next card forward" : "Fill in the required fields first (name, slip # and amount for Nagastos)"} onClick={goNext}>Next slip<Icon name="open" /></button>
      )}
    </div>
  );
  const expenseSlip = (r: ExpenseLine, i: number, p: number) => {
    const warn = toCents(r.amount) !== 0 && !r.name.trim();
    const locked = readOnly || r.status === "DONE";
    return (
      <article key={`e-${r.id ?? i}`} className={`req-slip ${p === cur ? "" : "is-off"} ${warn ? "warn" : ""} ${r.status === "DONE" ? "settled" : showStatus && toCents(r.amount) !== 0 ? "awaiting" : ""}`}
        title={r.status === "DONE" && r.settledAt ? `Done. Remitted; marked done by ${r.settledBy?.name ?? "?"} on ${new Date(r.settledAt).toLocaleString("en-PH")}` : undefined}>
        {slipHead("NAGASTOS SLIP", <SlipInput value={r.status === "DONE" && r.slip ? r.slip.number : r.receiptNo} disabled={locked} available={slips.available} taken={takenBy(i)} label={`Expense ${i + 1} slip number`} onChange={(v) => patch(setExpenses, i, { receiptNo: v })} />, "Slip # *")}
        <label className="req-line"><span>Date</span><input type="date" min="2000-01-01" max="2100-12-31" value={r.date || report.reportDate} disabled={locked} onChange={(e) => patch(setExpenses, i, { date: dayValue(e.target.value) })} aria-label={`Expense ${i + 1} date`} title={r.settledAt ? `Remitted ${new Date(r.settledAt).toLocaleDateString("en-PH", { dateStyle: "medium" })}` : "The day this expense happened"} /></label>
        <label className="req-line"><span>Name</span><input value={r.name} disabled={locked} onChange={(e) => patch(setExpenses, i, { name: e.target.value })} aria-label={`Expense ${i + 1} name`} /></label>
        <label className="req-line"><span>Category</span>
          <select value={r.category} disabled={locked} onChange={(e) => patch(setExpenses, i, { category: e.target.value as ExpenseCategory })} aria-label={`Expense ${i + 1} category`}>
            {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
          </select>
        </label>
        <label className="req-line"><span>Amount ₱</span><input className="num" inputMode="decimal" value={r.amount} disabled={locked} onChange={(e) => patch(setExpenses, i, { amount: cleanAmount(e.target.value) })} aria-label={`Expense ${i + 1} amount`} onKeyDown={(e) => { if (e.key === "Enter" && expenseReady(r, i)) { e.preventDefault(); goNext(); } }} /></label>
        {showStatus && <footer className="req-foot">
          <span className={`chip ${r.status === "DONE" ? "approved" : "draft"}`}>{r.status === "DONE" ? "Done" : "Pending"}</span>
          {r.status === "DONE" && <Receipts line={r} />}
          <span className="req-actions no-print">
            {canMarkDone && r.status === "PENDING" && toCents(r.amount) !== 0 && (
              <button className="mini" disabled={busy || dirty || !r.id} title={!r.id || dirty ? "Saving first…" : "They have remitted"} onClick={() => settle(i, true)} aria-label={`Mark expense ${i + 1} done`}><Icon name="check" />Mark done</button>
            )}
            {onSettle && r.id && r.status === "DONE" && (
              <button className="mini" disabled={busy} onClick={() => settle(i, false)} title="Put this slip back to Pending so it can be changed" aria-label={`Edit expense ${i + 1}: put back to pending`}><Icon name="undo" />Edit</button>
            )}
          </span>
        </footer>}
        {r.status === "DONE" && !readOnly && onSettle && <p className="req-locked no-print">Marked Done, so this slip is locked. Press <strong>Edit</strong> to put it back to Pending (a reason is recorded), change it, then Mark done again.</p>}
        {slipNav(locked || expenseReady(r, i), p, locked ? undefined : () => removeSlot(p))}
      </article>
    );
  };
  const incomeSlip = (r: IncomeLine, i: number, p: number) => {
    const warn = toCents(r.amount) !== 0 && !r.name.trim();
    return (
      <article key={`i-${i}`} className={`req-slip ${p === cur ? "" : "is-off"} ${warn ? "warn" : ""} ${r.paymentType !== "CASH" ? "noncash" : ""}`}>
        {slipHead("PUMASOK SLIP", i + 1)}
        <label className="req-line"><span>Date</span><input type="date" min="2000-01-01" max="2100-12-31" value={r.date || report.reportDate} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { date: dayValue(e.target.value) })} aria-label={`Sale ${i + 1} date`} /></label>
        <label className="req-line"><span>Name</span><input value={r.name} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { name: e.target.value })} aria-label={`Sale ${i + 1} name`} /></label>
        <label className="req-line"><span>Area</span><input value={r.area} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { area: e.target.value })} aria-label={`Sale ${i + 1} area`} /></label>
        <label className="req-line"><span>Vehicle</span><input value={r.vehicle} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { vehicle: e.target.value })} aria-label={`Sale ${i + 1} vehicle`} /></label>
        <label className="req-line"><span>Payment</span>
          <select value={r.paymentType} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { paymentType: e.target.value as PaymentType })} aria-label={`Sale ${i + 1} payment type`}>
            {PAYMENT_TYPES.map((x) => <option key={x} value={x}>{PAYMENT_LABEL[x]}</option>)}
          </select>
        </label>
        <label className="req-line"><span>Ref #</span><input value={r.ref} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { ref: e.target.value })} aria-label={`Sale ${i + 1} reference`} /></label>
        <div className="req-line"><span>Receipt</span>{incomeReceipt(r, i, false)}</div>
        <label className="req-line"><span>Amount ₱</span><input className="num" inputMode="decimal" value={r.amount} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { amount: cleanAmount(e.target.value) })} aria-label={`Sale ${i + 1} amount`} onKeyDown={(e) => { if (e.key === "Enter" && lineReady(r)) { e.preventDefault(); goNext(); } }} /></label>
        {slipNav(readOnly || lineReady(r), p, readOnly ? undefined : () => removeSlot(p))}
      </article>
    );
  };
  /** Cards still waiting to be remitted (expenses not Done yet), by position in the deck. */
  const pendingPos = deck.flatMap((d, p) => (d.kind === "e" && expenses[d.idx].status === "PENDING" && !isBlankLine(expenses[d.idx]) ? [p] : []));
  const jumpPending = () => { const n = pendingPos.find((p) => p > cur) ?? pendingPos[0]; if (n !== undefined) setPos(n); };
  const historyItems: HistItem[] = layout !== "cards" ? [] : deck.map((d, p) => {
    if (d.kind === "e") {
      const r = expenses[d.idx];
      return { date: r.date || report.reportDate, p, kind: "e", status: r.status === "DONE" ? "done" : "pending", name: r.name, slip: r.status === "DONE" && r.slip ? r.slip.number : r.receiptNo, amount: money(toCents(r.amount)), sub: CATEGORY_LABEL[r.category], extra: "" };
    }
    const r = incomes[d.idx];
    return { date: r.date || report.reportDate, p, kind: "i", status: "sale", name: r.name, slip: "", amount: money(toCents(r.amount)), sub: [r.area, r.vehicle, PAYMENT_LABEL[r.paymentType]].filter(Boolean).join(" · "), extra: r.ref };
  });
  const deckCard = layout !== "cards" ? null : (
    <section className="input-card deck" aria-label="Input">
      <div className="deck-switcher no-print" role="tablist" aria-label="Cards">
        {deck.map((d, p) => {
          const r = d.kind === "e" ? expenses[d.idx] : incomes[d.idx];
          const done = d.kind === "e" && (r as ExpenseLine).status === "DONE";
          const state = d.kind === "i" ? "Pumasok" : !showStatus ? "Nagastos" : done ? "Nagastos, Done" : "Nagastos, Pending";
          return (
            <button key={`${d.kind}${d.idx}`} role="tab" aria-selected={p === cur} title={`Card ${p + 1}: ${r.name.trim() || "(no name)"} · ${state}`}
              className={`dchip ${d.kind === "i" ? "inc" : done ? "done" : "pending"} ${p === cur ? "on" : ""}`} onClick={() => setPos(p)}>
              {p + 1}<small>{d.kind === "i" ? "P" : done ? "✓" : "N"}</small>
            </button>
          );
        })}
        {!readOnly && <button className={`dchip add ${onChooser ? "on" : ""}`} title="Start a new card" aria-label="New card" onClick={() => setPos(deck.length)}>+</button>}
        {showStatus && pendingPos.length > 0 && <button className="ghost dark mini" onClick={jumpPending} title="Go to the next Nagastos card that is not Done yet">Next pending ({pendingPos.length})</button>}
      </div>
      <div className="deck-stack">
        <div className="deck-front">
          {deck.map((d, p) => (d.kind === "e" ? expenseSlip(expenses[d.idx], d.idx, p) : incomeSlip(incomes[d.idx], d.idx, p)))}
          {onChooser && (
            <article className="req-slip chooser no-print">
              {slipHead("NEW SLIP", deck.length + 1)}
              <div className="ghost-lines" aria-hidden="true">{["Name", "Category", "Slip #", "Amount ₱"].map((l) => <div key={l} className="req-line"><span>{l}</span><i /></div>)}</div>
              <div className="chooser-dialog" role="dialog" aria-label="What type of slip is this?">
                {readOnly ? <p className="muted">Nothing more was entered on this sheet.</p> : (
                  <>
                    <div className="chooser-box">
                      <button onClick={() => choose("e")}>Nagastos?</button>
                      <button onClick={() => choose("i")}>Pumasok?</button>
                    </div>
                  </>
                )}
              </div>
              {deck.length > 0 && <div className="req-nav"><button className="ghost dark mini" onClick={goBack}><Icon name="back" />Back</button><span className="muted">New card</span><span /></div>}
            </article>
          )}
        </div>
      </div>
      <div className="deck-totals no-print">
        <span>Total Gastos <strong>{money(t.totalGastos)}</strong> {showStatus && <em title={`Done ${money(doneCents)}`}>Pending {money(pendingCents)}</em>}</span>
        <span>Total Benta <strong>{money(t.totalBenta)}</strong></span>
        <span className="muted">{deck.length} slip(s){showStatus && pendingCount > 0 ? ` · ${pendingCount} pending` : ""}</span>
      </div>
    </section>
  );
  const remittedCard = (
    <section className="card remitted-card">
      <h2>Remitted <small>sukli returned from Nagastos</small></h2>
      <div className="scroll">
        <table className="ledger remitted">
          <colgroup><col className="c-no" /><col /><col className="c-ref" /><col className="c-remarks" /><col className="c-ref" /><col className="c-amt" /></colgroup>
          <thead>
            <tr><th className="ctr">#</th><th>Name</th><th title="Approval slip number, for example SL-000123">Slip #</th><th>Remarks</th><th>Receipt</th><th className="num">Amount</th></tr>
          </thead>
          <tbody>
            {doneLines.length === 0 ? (
              <tr><td colSpan={6} className="empty-row">Nothing returned yet. A person appears here when their Nagastos line is marked Done.</td></tr>
            ) : doneLines.slice(remPage.start, remPage.end).map((l, j) => { const i = remPage.start + j; return (
              <tr key={l.id}>
                <td className="ctr">{i + 1}</td>
                <td>{l.name}</td>
                <td>{l.slip?.number ?? l.receiptNo}</td>
                <td>{l.returnNote}</td>
                <td><ReceiptButtons proofs={l.proofs ?? []} /></td>
                <td className="num ro">{toCents(l.returnedAmount) === 0 ? "-" : formatPeso(toCents(l.returnedAmount))}</td>
              </tr>
            ); })}
          </tbody>
          <tfoot>
            <tr><td colSpan={5}>Total sukli</td><td className="num">{money(t.totalRemitted)}</td></tr>
          </tfoot>
        </table>
      </div>
      <Pager page={remPage.page} pageSize={remPage.pageSize} total={doneLines.length} onPage={remPage.goToPage} onPageSize={remPage.setPageSize} />
    </section>
  );
  const signoffCard = (
    <section className="card signoff">
    <Sign label="Prepared by" name={report.preparedBy.name} />
    <Sign label="Approved by" name={report.approvedBy?.name ?? ""} note={report.approvedAt ? new Date(report.approvedAt).toLocaleString("en-PH") : ""} />
    </section>
  );
  const cashCard = (
    <section className="card cash-card">
      <h2>Cash summary</h2>
      <dl className="sum">
        <div><dt>Allowance (starting cash)</dt><dd>
          <input className="num inline" inputMode="decimal" value={allowance} disabled={readOnly} onChange={(e) => setAllowance(cleanAmount(e.target.value))} aria-label="Allowance" placeholder="0.00" />
        </dd></div>
        <div><dt>Total Benta (all sales)</dt><dd>{money(t.totalBenta)}</dd></div>
        <div className="sub"><dt>less: not cash (GCash / bank / utang)</dt><dd>- {money(t.nonCashBenta)}</dd></div>
        <div><dt>Cash Benta</dt><dd>{money(t.cashBenta)}</dd></div>
        <div className="rule"><dt>Allowance + Cash Benta</dt><dd>{money(t.cashAvailable)}</dd></div>
        <div><dt>less: Total Gastos</dt><dd>- {money(t.totalGastos)}</dd></div>
        <div className="sub"><dt>of which Gas</dt><dd>{money(t.byCategory.GAS)}</dd></div>
        {showStatus && <div className="sub"><dt>of which still Pending (not yet remitted)</dt><dd>{money(pendingCents)}</dd></div>}
        {showStatus && <div><dt>plus: Sukli returned (see Remitted)</dt><dd>+ {money(t.totalRemitted)}</dd></div>}
        <div className="big"><dt>MONEY REMIT (expected)</dt><dd>{money(t.moneyRemit)}</dd></div>
      </dl>
      <label className="remarks">
        Remarks
        <textarea rows={3} value={remarks} disabled={readOnly} onChange={(e) => setRemarks(e.target.value)} />
      </label>
    </section>
  );

  return (
    <div className="fr">
      {/* ---------- Back link + Checks (screen only), first thing on the page ---------- */}
      <div className="fr-top no-print">
        {back}
        {!readOnly && (
          <section className={`checks compact ${allProblems.length === 0 ? "ok" : ""}`} aria-live="polite">
            <strong>Checks</strong>
            {allProblems.length === 0 ? <span>Nothing missing. Ready to publish.</span> : <ul>{allProblems.map((m) => <li key={m}>{m}</li>)}</ul>}
          </section>
        )}
      </div>
      {settling !== null && onSettle && (
        <SettleDialog name={expenses[settling].name} amount={expenses[settling].amount} busy={busy} onCancel={() => setSettling(null)} defaultSlip={expenses[settling].receiptNo} proofCount={expenses[settling].proofs?.length ?? 0} onConfirm={(returned, note, slip, files) => apply(expenses[settling], { done: true, returned, note, slip, files })} />
      )}

      <div className="fr-actionbar no-print">
        <div className="fr-status">
          <span className={`chip ${report.status.toLowerCase()}`}>{report.status}</span>
          <strong>{longDate(report.reportDate)}</strong>
          <span className="muted">Sheet #{report.no}</span>
          {!readOnly && (
            <span className={`save-state ${auto.state}`} role="status" aria-live="polite" title={auto.message || undefined}>
              {auto.state === "saving" ? "Saving…"
                : auto.state === "offline" ? "Offline: kept on this device, saves when back online"
                : auto.state === "error" ? `Not saved: ${auto.message}`
                : dirty ? "Saving soon…" : "All changes saved"}
            </span>
          )}
        </div>
        <div className="fr-actions">
          {onHistory && <button className="ghost dark" onClick={onHistory}><Icon name="history" />History</button>}
          <button className="ghost dark" onClick={printSheet} title="Opens the print dialog. Choose Save as PDF there for a file."><Icon name="print" />Print / PDF</button>
          {!readOnly && (
            <>
              <button className="ghost dark" disabled={busy || !dirty || auto.state === "saving"} onClick={() => void auto.flush()}><Icon name="save" />Save now</button>
              <button disabled={busy} onClick={publish}><Icon name="send" />Submit</button>
            </>
          )}
        </div>
      </div>

      {draft && !readOnly && (
        <div className="banner returned no-print" role="status">
          <strong>Restored your unsaved entries</strong> from {new Date(draft.at).toLocaleString("en-PH")}.
          {draft.stale && " The sheet was also changed on the server since then; saving will replace those changes."}
          {" "}<button className="ghost dark" onClick={useServerVersion}>Use the server's version instead</button>
        </div>
      )}

      {report.status === "RETURNED" && report.returnReason && (
        <div className="banner returned no-print" role="status">
          <strong>Returned{report.returnedBy ? ` by ${report.returnedBy.name}` : ""}:</strong> {report.returnReason}
        </div>
      )}

      <PrintSheet report={report} branch={branch} timeStart={timeStart} timeEnd={timeEnd} otApproved={otApproved} otBy={otBy} expenses={expenses} incomes={incomes} totals={t} remarks={remarks} showStatus={showStatus} pendingCents={pendingCents} />

      <div className="fr-sheet">
      <RowPeek />
        {/* ---------- Header ---------- */}
        <section className="card head">
          <div className="print-title">
            <img src="/alaeh-logo.png" alt="" />
            <div><small className="company">Ala Eh Product Ventures</small><h1>FINANCE REPORT</h1></div>
          </div>
          <div className="head-grid">
            <Field label="Prepared by"><input value={report.preparedBy.name} readOnly tabIndex={-1} /></Field>
            <Field label="Branch / Shift"><input value={branch} disabled={readOnly} onChange={(e) => setBranch(e.target.value)} /></Field>
            <Field label="Date"><input value={longDate(report.reportDate)} readOnly tabIndex={-1} /></Field>
            <Field label="Day"><input value={day} readOnly tabIndex={-1} /></Field>
            <Field label="Time start" icon="login"><TimeField label="Time start" value={timeStart} disabled={readOnly} onChange={setTimeStart} /></Field>
            <Field label="Time end" icon="logout"><TimeField label="Time end" value={timeEnd} disabled={readOnly} onChange={setTimeEnd} /></Field>
            <Field label="OT approved">
              <select value={otApproved ? "yes" : "no"} disabled={readOnly} onChange={(e) => setOtApproved(e.target.value === "yes")}>
                <option value="no">No</option>
                <option value="yes">Yes</option>
              </select>
            </Field>
            <Field label="OT approved by">
              <input value={otBy} onChange={(e) => setOtBy(e.target.value)} disabled={readOnly || !otApproved} />
            </Field>
          </div>
        </section>

        {layout === "cards" ? (
          <div className={`cards-layout ${showStatus ? "" : "no-remit"}`}>
            {deckCard}
            {showStatus && <div className="cards-remitted">{remittedCard}</div>}
            <div className="cards-cash">{cashCard}</div>
            <HistoryCards withStatus={showStatus} items={historyItems} current={cur} onPick={setPos} onAudit={onHistory} />
            <div className="cards-sign">{signoffCard}</div>
          </div>
        ) : (
          <>
            {/* Side by side on wide screens, stacked on narrow ones (see .ledgers in the CSS) */}
            <div className="ledgers">
              {expensesCard}
              {incomesCard}
            </div>

            {/* ---------- Remitted + Summary ---------- */}
            <div className="bottom">
              <div className="bottom-left">
                {showStatus && remittedCard}
                {signoffCard}
              </div>
              {cashCard}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Field({ label, icon, children }: { label: string; icon?: IconName; children: React.ReactNode }) {
  return (
    <label className={icon ? "field field-icon" : "field"} title={icon ? label : undefined}>
      {icon ? <span><Icon name={icon} size={15} /><span className="field-text">{label}</span></span> : <span>{label}</span>}
      {children}
    </label>
  );
}

function Sign({ label, name, note }: { label: string; name: string; note?: string }) {
  return (
    <div className="sign">
      <div className="sign-name">{name || " "}</div>
      <span>{label}{note ? ` · ${note}` : ""}</span>
    </div>
  );
}

interface HistItem { date: string; p: number; kind: "e" | "i"; status: "pending" | "done" | "sale"; name: string; slip: string; amount: string; sub: string; extra: string }
type HistFilter = "all" | "pending" | "done" | "nagastos" | "pumasok";
const FILTERS: { id: HistFilter; label: string }[] = [{ id: "all", label: "All" }, { id: "pending", label: "Pending" }, { id: "done", label: "Done" }, { id: "pumasok", label: "Pumasok" }];
const FILTERS_PLAIN: { id: HistFilter; label: string }[] = [{ id: "all", label: "All" }, { id: "nagastos", label: "Nagastos" }, { id: "pumasok", label: "Pumasok" }];

/** Every card on the sheet as a small entry: filter by status, search by anything on it, click to bring it forward. */
function HistoryCards({ withStatus, items, current, onPick, onAudit }: { withStatus: boolean; items: HistItem[]; current: number; onPick: (p: number) => void; onAudit?: () => void }) {
  const [filter, setFilter] = useState<HistFilter>("all");
  const [q, setQ] = useState("");
  const count = (f: HistFilter) => items.filter((i) => (f === "all" ? true : f === "pending" ? i.status === "pending" : f === "done" ? i.status === "done" : f === "nagastos" ? i.kind === "e" : i.kind === "i")).length;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shownItems = items.filter((i) => {
    if (filter === "pending" && i.status !== "pending") return false;
    if (filter === "done" && i.status !== "done") return false;
    if (filter === "pumasok" && i.kind !== "i") return false;
    if (filter === "nagastos" && i.kind !== "e") return false;
    if (!words.length) return true;
    const hay = [i.kind === "e" ? "nagastos expense" : "pumasok sale", i.status, i.name, i.slip, i.slip.replace(/\D/g, "").replace(/^0+/, ""), i.amount, i.sub, i.extra, i.date, shortDate(i.date), `card ${i.p + 1}`].join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  return (
    <section className="card history-card no-print">
      <div className="hist-head">
        <h2>History</h2>
        {onAudit && <button className="ghost dark mini" onClick={onAudit} title="Who did what, and when"><Icon name="history" />Audit trail</button>}
      </div>
      <input className="hist-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, slip #, amount, category…" aria-label="Search cards" />
      <div className="hist-filters" role="group" aria-label="Filter cards">
        {(withStatus ? FILTERS : FILTERS_PLAIN).map((f) => <button key={f.id} className={`hist-chip ${filter === f.id ? "on" : ""}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label} <span>{count(f.id)}</span></button>)}
      </div>
      <ol className="hist-list">
        {shownItems.length === 0 ? <li className="muted small hist-empty">{items.length === 0 ? "No cards yet." : "No card matches."}</li> : shownItems.map((i) => (
          <li key={i.p}>
            <button className={`hist-card ${i.status} ${i.p === current ? "on" : ""}`} onClick={() => onPick(i.p)} title="Bring this card forward">
              <span className="hist-top"><strong>{i.name.trim() || "(no name)"}</strong><b>{i.amount}</b></span>
              <span className="hist-sub">
                <span className={`hist-tag ${i.status}`}>{i.status === "done" ? "Done" : i.status === "pending" ? (withStatus ? "Pending" : "Nagastos") : "Pumasok"}</span>
                {i.slip && <span className="slip-tag">{i.slip}</span>}
                <span className="muted">{shortDate(i.date)}</span>
                {i.sub && <span className="muted">{i.sub}</span>}
                <span className="hist-no">#{i.p + 1}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
