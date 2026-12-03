import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./Icon";
import {
  EXPENSE_CATEGORIES,
  PAYMENT_TYPES,
  computeSheet,
  formatPeso,
  toCents,
  cleanAmount,
} from "./lib/money";
import { SettleDialog } from "./SettleDialog";
import { useDialog } from "./Dialogs";
import { useAuth } from "./auth";
import { clearDraft, loadDraft, saveDraft } from "./lib/draftStore";
import { useAutosave, type RunResult } from "./lib/useAutosave";
import type { ExpenseCategory, ExpenseLine, IncomeLine, PaymentType, ReportDto, SavePayload, SettleInput } from "./types";
import "./finance-report.css";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const PAYMENT_LABEL: Record<PaymentType, string> = { CASH: "Cash", GCASH: "GCash", BANK: "Bank", CREDIT: "Utang (credit)" };
const CATEGORY_LABEL: Record<ExpenseCategory, string> = { GAS: "Gas", SUPPLIES: "Supplies", FARE: "Fare", FOOD: "Food", ALLOWANCE: "Allowance", OTHER: "Other" };

/** A new expense always starts Pending: the money is out until the person remits. */
const newExpense = (): ExpenseLine => ({ name: "", category: "OTHER", receiptNo: "", amount: "", status: "PENDING", returnedAmount: "0.00", returnNote: "", settledAt: null, settledBy: null });
const newIncome = (): IncomeLine => ({ name: "", area: "", vehicle: "", paymentType: "CASH", ref: "", amount: "" });

/** A saved "0.00" would look like data; show it as an empty cell instead. */
const shown = (a: string) => (toCents(a) === 0 ? "" : a);
const money = (c: number) => `₱ ${formatPeso(c)}`;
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
    expenses: f.expenses.map((e) => ({ id: e.id, name: e.name, category: e.category, receiptNo: e.receiptNo, amount: e.amount })),
    incomes: f.incomes,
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
  const kept = new Set<number>();
  const expenses: ExpenseLine[] = draft.expenses.map((e) => {
    const srv = e.id !== undefined ? known.get(e.id) : undefined;
    // A Done line is frozen: the server's copy always wins. A line the server no longer has is re-created.
    if (srv && srv.status === "DONE") { kept.add(srv.id!); return { ...srv, amount: shown(srv.amount) }; }
    if (srv) kept.add(srv.id!);
    return { ...(srv ?? newExpense()), id: srv?.id, name: e.name, category: e.category, receiptNo: e.receiptNo, amount: e.amount };
  });
  for (const l of report.expenses) if (l.status === "DONE" && !kept.has(l.id!)) expenses.push({ ...l, amount: shown(l.amount) });
  return {
    branch: draft.branch, timeStart: draft.timeStart, timeEnd: draft.timeEnd, otApproved: draft.otApproved,
    otBy: draft.otApprovedBy, allowance: draft.allowance === "0" ? "" : draft.allowance, remarks: draft.remarks,
    expenses: expenses.length ? expenses : [newExpense()],
    incomes: draft.incomes.length ? draft.incomes : [newIncome()],
  };
}

const isBlankLine = (e: { name: string; amount: string }) => e.name.trim() === "" && toCents(e.amount) === 0;

export function FinanceReport({ report, readOnly, busy, problems, onAutosave, onPublish, onSettle, onHistory, back }: Props) {
  const { user } = useAuth();
  const dialog = useDialog();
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
    lastSaved.current = JSON.stringify({ ...sent, expenses: withIds });
    baseRef.current = r.report.updatedAt;
    setExpenses((prev) => prev.map((row, i) => {
      const was = sent.expenses[i];
      const id = withIds[i]?.id;
      return row.id === undefined && was && id !== undefined && row.name === was.name && row.amount === was.amount ? { ...row, id } : row;
    }));
    return { ok: true };
  };
  useEffect(() => { if (!dirty && draft) setDraft(null); }, [dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  const auto = useAutosave({ enabled: !readOnly, dirty, snapshot, run: runSave });

  const useServerVersion = () => {
    const f = seedFields(report, null);
    setBranch(f.branch); setTimeStart(f.timeStart); setTimeEnd(f.timeEnd); setOtApproved(f.otApproved); setOtBy(f.otBy);
    setAllowance(f.allowance); setRemarks(f.remarks); setExpenses(f.expenses); setIncomes(f.incomes);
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
  const addExpense = () => {
    pendingFocus.current = `Expense ${expenses.length + 1} name`;
    setExpenses((p) => [...p, newExpense()]);
  };
  const addIncome = () => {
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
  const expNoReceipt = expenses.filter((r) => toCents(r.amount) !== 0 && !r.receiptNo.trim()).length;
  const expLines = expenses.filter((r) => toCents(r.amount) !== 0).length;

  const issues: string[] = [];
  if (!timeStart || !timeEnd) issues.push("Time start / end is missing.");
  if (otApproved && !otBy.trim()) issues.push("OT is marked approved but nobody is named.");
  if (expNoName) issues.push(`${expNoName} expense line(s) have an amount but no name.`);
  if (incNoName) issues.push(`${incNoName} sales line(s) have an amount but no name.`);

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
    if (updated) setExpenses((prev) => prev.map((r) => (r.id === updated.id ? { ...r, status: updated.status, returnedAmount: updated.returnedAmount, returnNote: updated.returnNote, settledAt: updated.settledAt, settledBy: updated.settledBy } : r)));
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
  const doneLines = expenses.filter((l) => l.status === "DONE");

  const allProblems = problems.length ? problems : issues;

  return (
    <div className="fr">
      {/* ---------- Back link + Checks (screen only), first thing on the page ---------- */}
      <div className="fr-top no-print">
        {back}
        {!readOnly && (
          <section className={`checks compact ${allProblems.length === 0 ? "ok" : ""}`} aria-live="polite">
            <strong>Checks</strong>
            {allProblems.length === 0 ? <span>Nothing missing. Ready to publish.</span> : <ul>{allProblems.map((m) => <li key={m}>{m}</li>)}</ul>}
            {expNoReceipt > 0 && <span className="note">{expNoReceipt} of {expLines} expense line(s) have no OR / receipt number.</span>}
          </section>
        )}
      </div>
      {settling !== null && onSettle && (
        <SettleDialog name={expenses[settling].name} amount={expenses[settling].amount} busy={busy} onCancel={() => setSettling(null)} onConfirm={(returned, note) => apply(expenses[settling], { done: true, returned, note })} />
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
          <button className="ghost dark" onClick={() => window.print()}><Icon name="print" />Print</button>
          {!readOnly && (
            <>
              <button className="ghost dark" disabled={busy || !dirty || auto.state === "saving"} onClick={() => void auto.flush()}><Icon name="save" />Save now</button>
              <button disabled={busy} onClick={publish}><Icon name="send" />Publish to admin</button>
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

      <div className="fr-sheet">
        {/* ---------- Header ---------- */}
        <section className="card head">
          <div className="print-title">
            <img src="/alaeh-logo.png" alt="" />
            <h1>FINANCE REPORT</h1>
          </div>
          <div className="head-grid">
            <Field label="Prepared by"><input value={report.preparedBy.name} readOnly tabIndex={-1} /></Field>
            <Field label="Branch / Shift"><input value={branch} disabled={readOnly} onChange={(e) => setBranch(e.target.value)} /></Field>
            <Field label="Date"><input value={longDate(report.reportDate)} readOnly tabIndex={-1} /></Field>
            <Field label="Day"><input value={day} readOnly tabIndex={-1} /></Field>
            <Field label="Time start"><input type="time" value={timeStart} disabled={readOnly} onChange={(e) => setTimeStart(e.target.value)} /></Field>
            <Field label="Time end"><input type="time" value={timeEnd} disabled={readOnly} onChange={(e) => setTimeEnd(e.target.value)} /></Field>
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

        {/* Side by side on wide screens, stacked on narrow ones (see .ledgers in the CSS) */}
        <div className="ledgers">
        {/* ---------- Nagastos ---------- */}
        <section className="card">
          <h2>Nagastos <small>expenses: money released, pending until the person remits</small></h2>
          <div className="scroll">
            <table className="ledger wide">
              <colgroup>
                <col className="c-no" /><col /><col className="c-cat" /><col className="c-ref" /><col className="c-amt" /><col className="c-status" /><col className="c-x" />
              </colgroup>
              <thead>
                <tr><th className="ctr">#</th><th>Name</th><th>Category</th><th title="Official receipt / receipt number">OR #</th><th className="num">Amount</th><th className="ctr">Status</th><th className="no-print" /></tr>
              </thead>
              <tbody>
                {expenses.map((r, i) => {
                  const warn = toCents(r.amount) !== 0 && !r.name.trim();
                  const locked = readOnly || r.status === "DONE";
                  return (
                    <tr key={r.id ?? `new-${i}`} className={`${warn ? "warn" : ""} ${r.status === "DONE" ? "settled" : ""}`}>
                      <td className="no">{i + 1}</td>
                      <td><input value={r.name} disabled={locked} onChange={(e) => patch(setExpenses, i, { name: e.target.value })} aria-label={`Expense ${i + 1} name`} /></td>
                      <td>
                        <select value={r.category} disabled={locked} onChange={(e) => patch(setExpenses, i, { category: e.target.value as ExpenseCategory })} aria-label={`Expense ${i + 1} category`}>
                          {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
                        </select>
                      </td>
                      <td><input value={r.receiptNo} disabled={locked} onChange={(e) => patch(setExpenses, i, { receiptNo: e.target.value })} aria-label={`Expense ${i + 1} receipt number`} /></td>
                      <td><input className="num" inputMode="decimal" value={r.amount} disabled={locked} onChange={(e) => patch(setExpenses, i, { amount: cleanAmount(e.target.value) })} aria-label={`Expense ${i + 1} amount`} onKeyDown={enterAdds(i === expenses.length - 1, r.amount, addExpense)} /></td>
                      <td className="status-cell">
                        <span
                          className={`chip ${r.status === "DONE" ? "approved" : "published"}`}
                          title={r.status === "DONE" && r.settledAt ? `Remitted. Marked done by ${r.settledBy?.name ?? "?"} on ${new Date(r.settledAt).toLocaleString("en-PH")}` : "Waiting for the person to remit"}
                        >
                          {r.status === "DONE" ? "Done" : "Pending"}
                        </span>
                        {onSettle && r.status === "PENDING" && toCents(r.amount) !== 0 && (
                          <button className="mini no-print" disabled={busy || dirty || !r.id} title={!r.id || dirty ? "Saving first…" : "They have remitted"} onClick={() => settle(i, true)} aria-label={`Mark expense ${i + 1} done`}><Icon name="check" />Mark done</button>
                        )}
                        {onSettle && r.id && r.status === "DONE" && (
                          <button className="mini link no-print" disabled={busy} onClick={() => settle(i, false)} aria-label={`Put expense ${i + 1} back to pending`}><Icon name="undo" />Undo</button>
                        )}
                      </td>
                      <td className="x no-print">{!locked && <button className="rm" title="Remove line" aria-label={`Remove expense ${i + 1}`} onClick={() => removeRow(setExpenses, expenses, newExpense, i)}><Icon name="x" /></button>}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr><td colSpan={4}>Total Gastos</td><td className="num">{money(t.totalGastos)}</td><td colSpan={2} className="pending-sum" title={`Done ${money(doneCents)}`}>Pending {money(pendingCents)}</td></tr>
              </tfoot>
            </table>
          </div>
          <div className="ledger-foot no-print">
            {!readOnly ? <button className="ghost" onClick={addExpense}><Icon name="plus" />Add expense</button> : <span />}
            <span>{expenses.length} line(s){pendingCount > 0 ? ` · ${pendingCount} pending` : ""}</span>
          </div>
        </section>

        {/* ---------- Pumasok na Pera ---------- */}
        <section className="card">
          <h2>Pumasok na Pera <small>sales / money in</small></h2>
          <div className="scroll">
            <table className="ledger wider">
              <colgroup>
                <col className="c-no" /><col /><col className="c-area" /><col className="c-vehicle" /><col className="c-pay" /><col className="c-ref" /><col className="c-amt" /><col className="c-x" />
              </colgroup>
              <thead>
                <tr><th className="ctr">#</th><th>Name</th><th>Area</th><th>Vehicle</th><th>Payment</th><th title="Reference number (GCash, bank, etc.)">Ref #</th><th className="num">Amount</th><th className="no-print" /></tr>
              </thead>
              <tbody>
                {incomes.map((r, i) => {
                  const warn = toCents(r.amount) !== 0 && !r.name.trim();
                  return (
                    <tr key={i} className={`${warn ? "warn" : ""} ${r.paymentType !== "CASH" ? "noncash" : ""}`}>
                      <td className="no">{i + 1}</td>
                      <td><input value={r.name} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { name: e.target.value })} aria-label={`Sale ${i + 1} name`} /></td>
                      <td><input value={r.area} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { area: e.target.value })} aria-label={`Sale ${i + 1} area`} /></td>
                      <td><input value={r.vehicle} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { vehicle: e.target.value })} aria-label={`Sale ${i + 1} vehicle`} /></td>
                      <td>
                        <select value={r.paymentType} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { paymentType: e.target.value as PaymentType })} aria-label={`Sale ${i + 1} payment type`}>
                          {PAYMENT_TYPES.map((p) => <option key={p} value={p}>{PAYMENT_LABEL[p]}</option>)}
                        </select>
                      </td>
                      <td><input value={r.ref} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { ref: e.target.value })} aria-label={`Sale ${i + 1} reference`} /></td>
                      <td><input className="num" inputMode="decimal" value={r.amount} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { amount: cleanAmount(e.target.value) })} aria-label={`Sale ${i + 1} amount`} onKeyDown={enterAdds(i === incomes.length - 1, r.amount, addIncome)} /></td>
                      <td className="x no-print">{!readOnly && <button className="rm" title="Remove line" aria-label={`Remove sale ${i + 1}`} onClick={() => removeRow(setIncomes, incomes, newIncome, i)}><Icon name="x" /></button>}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr><td colSpan={6}>Total Benta</td><td className="num">{money(t.totalBenta)}</td><td className="no-print" /></tr>
              </tfoot>
            </table>
          </div>
          <div className="ledger-foot no-print">
            {!readOnly ? <button className="ghost" onClick={addIncome}><Icon name="plus" />Add sale</button> : <span />}
            <span>{incomes.length} line(s)</span>
          </div>
        </section>

        </div>

        {/* ---------- Remitted + Summary ---------- */}
        <div className="bottom">
          <div className="bottom-left">
          <section className="card">
            <h2>Remitted <small>sukli returned from Nagastos</small></h2>
            <div className="scroll">
              <table className="ledger remitted">
                <colgroup><col className="c-no" /><col /><col className="c-ref" /><col className="c-remarks" /><col className="c-amt" /></colgroup>
                <thead>
                  <tr><th className="ctr">#</th><th>Name</th><th title="Official receipt / receipt number">OR #</th><th>Remarks</th><th className="num">Amount</th></tr>
                </thead>
                <tbody>
                  {doneLines.length === 0 ? (
                    <tr><td colSpan={5} className="empty-row">Nothing returned yet. A person appears here when their Nagastos line is marked Done.</td></tr>
                  ) : doneLines.map((l, i) => (
                    <tr key={l.id}>
                      <td className="ctr">{i + 1}</td>
                      <td>{l.name}</td>
                      <td>{l.receiptNo}</td>
                      <td>{l.returnNote}</td>
                      <td className="num ro">{toCents(l.returnedAmount) === 0 ? "-" : formatPeso(toCents(l.returnedAmount))}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr><td colSpan={4}>Total sukli</td><td className="num">{money(t.totalRemitted)}</td></tr>
                </tfoot>
              </table>
            </div>
          </section>
          <section className="card signoff">
          <Sign label="Prepared by" name={report.preparedBy.name} />
          <Sign label="Approved by" name={report.approvedBy?.name ?? ""} note={report.approvedAt ? new Date(report.approvedAt).toLocaleString("en-PH") : ""} />
          </section>
          </div>
          <section className="card">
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
              <div className="sub"><dt>of which still Pending (not yet remitted)</dt><dd>{money(pendingCents)}</dd></div>
              <div><dt>plus: Sukli returned (see Remitted)</dt><dd>+ {money(t.totalRemitted)}</dd></div>
              <div className="big"><dt>MONEY REMIT (expected)</dt><dd>{money(t.moneyRemit)}</dd></div>
            </dl>
            <label className="remarks">
              Remarks
              <textarea rows={3} value={remarks} disabled={readOnly} onChange={(e) => setRemarks(e.target.value)} />
            </label>
          </section>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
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
