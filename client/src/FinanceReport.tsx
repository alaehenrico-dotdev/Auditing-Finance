import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link } from "react-router-dom";
import { BgIcon, Icon } from "./Icon";
import { Sign } from "./SheetParts";
import { HistoryCards, type HistItem } from "./HistoryCards";
import { dayValue, longDate, shortDate } from "./lib/dates";
import { buildDeck, buildPayload, isBlankLine, newCashIn, isPendingIncome, newExpense, newIncome, seedFields, shown, startMode, startProblem, type Fields, type Slot } from "./lib/sheetFields";
import { StartingCashChoice } from "./StartingCashChoice";
import {
  EXPENSE_CATEGORIES,
  PAYMENT_TYPES,
  computeSheet,
  formatPeso,
  withdrawnByRole,
  toCents,
  cleanAmount,
} from "./lib/money";
import { ReceiptAttach, ReceiptButtons, Receipts } from "./Receipts";
import { SlipInput } from "./SlipInput";
import { Pager } from "./Pager";
import { RowPeek } from "./RowPeek";
import { useLayout } from "./lib/layout";
import { useLocalPage } from "./hooks/useLocalPage";
import { useAvailableSlips } from "./hooks/useAvailableSlips";
import { searchWords, slipDigits } from "./lib/cardSearch";
import { formatSlip, parseSlip, slipState } from "./lib/slips";
import { SettleDialog } from "./SettleDialog";
import { depositLabel, depositWhen } from "./lib/deposits";
import { SETTLE_ENABLED } from "./lib/features";
import { CATEGORY_LABEL, CHEQUE_REMINDER, PAYMENT_LABEL } from "./lib/labels";
import { PeriodDialog, type PeriodChoice } from "./PeriodDialog";
import { PrintPeriod } from "./PrintPeriod";
import { PrintSheet } from "./PrintSheet";
import { useDialog } from "./Dialogs";
import { useToast } from "./Toaster";
import { IncomeDoneDialog } from "./IncomeDoneDialog";
import { api } from "./api";
import { browserSave } from "./lib/pcCopy";
import { DueBadge } from "./DueBadge";
import { dueState } from "./lib/overdue";
import { clearSettleDraft } from "./lib/settleDraft";
import { liquidationOf } from "./lib/liquidation";
import { LiquidationDialog } from "./LiquidationDialog";
import { useAuth } from "./auth";
import { clearDraft, loadDraft, saveDraft } from "./lib/draftStore";
import { useAutosave, type RunResult } from "./lib/useAutosave";
import { WithdrawPanel, type WithdrawInput } from "./WithdrawPanel";
import type { CashInInput } from "./CashInDialog";
import type { CashInLine, ExpenseCategory, ExpenseLine, IncomeLine, PaymentType, PendingExpense, ReportDto, SavePayload, SettleInput, StartingChoice } from "./types";
import "./finance-report.css";
import { Spinner } from "./Loader";
import { statusLabel } from "./lib/statusLabel";

const money = (c: number) => `₱ ${formatPeso(c)}`;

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
  /** Publishes what is saved (the sheet flushes its autosave first). Resolves to the published report, or null if the server refused. */
  onPublish: () => Promise<ReportDto | null>;
  /** Present only for people allowed to mark expenses Done (the encoder). */
  onSettle?: (lineId: number, input: SettleInput) => Promise<ExpenseLine | null>;
  /** Present only while the encoder can still add receipts to sales lines. Resolves to the updated line. */
  onAttach?: (lineId: number, files: File[]) => Promise<IncomeLine | null>;
  /** Present while this person can take cash out of the sheet (anyone, unless it is approved). Resolves to an error message or null. */
  onWithdraw?: (v: WithdrawInput) => Promise<string | null>;
  /** Admin only: add a deposit to a published sheet, or the latest approved one. */
  onCashIn?: (v: CashInInput) => Promise<string | null>;
  onVoidWithdrawal?: (id: number, v: WithdrawInput) => Promise<string | null>;
  onHistory?: () => void;
  /** Present while the encoder can mark an estimated sale done (any sheet but an approved one). Resolves to the updated line. */
  onIncomeDone?: (lineId: number, amount: string, note: string) => Promise<IncomeLine | null>;
  /** Shown at the left of the top row, beside the Checks. */
  back?: React.ReactNode;
}

/** The Pumasok slips a set of sales lines uses. */
const heldSlips = (lines: { slip?: string }[]): ReadonlySet<number> => new Set(lines.map((l) => parseSlip(l.slip ?? "")).filter((n): n is number => n !== null));

export function FinanceReport({ report, readOnly, busy, problems, onAutosave, onPublish, onSettle, onAttach, onWithdraw, onCashIn, onVoidWithdrawal, onHistory, onIncomeDone, back }: Props) {
  const { user } = useAuth();
  const dialog = useDialog();
  const toast = useToast();
  const slips = useAvailableSlips(!readOnly);
  const pumasokSlips = useAvailableSlips(!readOnly, "PUMASOK");
  /** Pumasok slips the saved lines of this sheet already hold. The server no longer lists them as unused, but they are valid here. */
  const [mineSlips, setMineSlips] = useState<ReadonlySet<number>>(() => heldSlips(report.incomes));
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
  const [startChoice, setStartChoice] = useState(init.startingChoice);
  const [startNote, setStartNote] = useState(init.startingNote);
  const [remarks, setRemarks] = useState(init.remarks);
  const [expenses, setExpenses] = useState<ExpenseLine[]>(init.expenses);
  const [incomes, setIncomes] = useState<IncomeLine[]>(init.incomes);
  const [cashIns, setCashIns] = useState<CashInLine[]>(init.cashIns);
  const [deckRaw, setDeck] = useState<Slot[]>(() => buildDeck(init.expenses, init.incomes, init.cashIns, toCents(init.allowance) !== 0 || init.startingChoice !== null));
  /** A card can only point at a line that exists (a line removed in the Classic layout must never crash the Cards one). */
  const deck = useMemo(
    () => deckRaw.filter((d) => d.idx < (d.kind === "e" ? expenses.length : d.kind === "i" ? incomes.length : d.kind === "c" ? cashIns.length : 1)),
    [deckRaw, expenses.length, incomes.length, cashIns.length],
  );
  /** Mark done / sukli is parked (lib/features.ts). A sheet that already has Done lines still shows them, so no figure is hidden. */
  const hasDone = expenses.some((l) => l.status === "DONE");
  const showStatus = SETTLE_ENABLED || hasDone;
  const canMarkDone = SETTLE_ENABLED && !!onSettle;

  // Soft block: starting a new request for someone who still has an overdue advance only warns, it never stops the encoder.
  const [owed, setOwed] = useState<PendingExpense[]>([]);
  useEffect(() => {
    if (!canMarkDone) return;
    let live = true;
    api.pending(0, 200).then((p) => { if (live) setOwed(p.lines); }).catch(() => undefined);
    return () => { live = false; };
  }, [canMarkDone, report.id]);
  const warned = useRef(new Set<string>());
  const warnOverdue = (r: ExpenseLine) => {
    const key = r.name.trim().toLowerCase();
    if (!canMarkDone || !key || r.id || warned.current.has(key)) return;
    const late = owed.filter((l) => l.name.trim().toLowerCase() === key && dueState(l.date).kind === "late");
    if (late.length === 0) return;
    warned.current.add(key);
    const total = late.reduce((n, l) => n + toCents(l.amount), 0);
    const oldest = late.map((l) => l.date).sort()[0];
    toast.warn(`${r.name.trim()} still has ${late.length} overdue advance${late.length === 1 ? "" : "s"} (₱ ${formatPeso(total)}), the oldest from ${shortDate(oldest)}. Ask them to liquidate it first.`);
  };
  /** Which card is in front. deck.length is the "Nagastos? / Pumasok?" card that starts a new slip. */
  const [pos, setPos] = useState(0);

  const fields: Fields = { branch, timeStart, timeEnd, otApproved, otBy, allowance, startingChoice: startChoice, startingNote: startNote, remarks, expenses, incomes, cashIns };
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
    const held = heldSlips(sent.incomes);
    if (held.size !== mineSlips.size || [...held].some((n) => !mineSlips.has(n))) { // a Pumasok slip was just taken or let go
      pumasokSlips.reload();
      setMineSlips(held);
    }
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
    setAllowance(f.allowance); setStartChoice(f.startingChoice); setStartNote(f.startingNote); setRemarks(f.remarks); setExpenses(f.expenses); setIncomes(f.incomes); setCashIns(f.cashIns);
    setDeck(buildDeck(f.expenses, f.incomes, f.cashIns, toCents(f.allowance) !== 0 || f.startingChoice !== null)); setPos(0);
    clearDraft(uid, report.id);
    setDraft(null);
  };

  const startingMode = startMode(report.startingFrom, startChoice);
  // The previous sheet's cash can change while this one is open; the server already uses the new figure.
  const carried = !readOnly && startChoice === "PREVIOUS" ? report.startingFrom?.amount : undefined;
  useEffect(() => {
    if (carried !== undefined) setAllowance(startingMode === "CHOOSE" ? "" : shown(carried));
  }, [carried]); // eslint-disable-line react-hooks/exhaustive-deps
  const startReady = readOnly || startingMode === "CARRIED" || startingMode === "PROVISIONAL" || (startingMode === "MANUAL" ? toCents(allowance) !== 0 && startNote.trim().length >= 3 : startingMode === "OPEN" && toCents(allowance) !== 0);
  const chooseStart = (c: StartingChoice | null) => {
    const from = report.startingFrom;
    setStartChoice(c);
    if (c !== "MANUAL") setStartNote("");
    setAllowance(from && c === "PREVIOUS" ? shown(from.amount) : "");
  };

  const t = useMemo(
    () => computeSheet({
      incomes: incomes.filter((l) => !isPendingIncome(l)).map((l) => ({ payment: l.paymentType, chequeInRemit: l.chequeInRemit, amount: l.amount })),
      expenses: expenses.map((l) => ({ category: l.category, amount: l.amount })),
      allowance,
      cashIns,
      returned: expenses.filter((l) => l.status === "DONE").map((l) => ({ amount: l.returnedAmount })),
      withdrawn: toCents(report.totals.totalWithdrawn),
    }),
    [incomes, expenses, allowance, cashIns, report.totals.totalWithdrawn],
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
  // Nagastos status filter (Classic table). Rows keep their real numbers and indexes while hidden ones are skipped.
  const [expFilter, setExpFilter] = useState<"all" | "pending" | "overdue" | "done">("all");
  const expMatch = (r: ExpenseLine, f: typeof expFilter) =>
    f === "all" ? true : f === "done" ? r.status === "DONE" : r.status === "PENDING" && (f === "pending" || (toCents(r.amount) !== 0 && dueState(r.date || report.reportDate).kind === "late"));
  const expRows = expenses.flatMap((r, i) => (expMatch(r, expFilter) ? [{ r, i }] : []));
  const expPage = useLocalPage(expRows.length);
  // Pumasok filter: by how it was paid, or the lines that still have no receipt.
  const [incFilter, setIncFilter] = useState<"all" | "norc" | PaymentType>("all");
  const incMatch = (r: IncomeLine, f: typeof incFilter) => (f === "all" ? true : f === "norc" ? (r.proofs ?? []).length === 0 : r.paymentType === f);
  const incUsed = (r: IncomeLine) => r.name.trim() !== "" || toCents(r.amount) !== 0;
  const incRows = incomes.flatMap((r, i) => (incMatch(r, incFilter) ? [{ r, i }] : []));
  const incPage = useLocalPage(incRows.length);
  const doneLines = expenses.filter((l) => l.status === "DONE");
  // Remitted cards fold open and shut; the first one starts open.
  const [remOpen, setRemOpen] = useState<Record<number, boolean>>({});
  const remPage = useLocalPage(doneLines.length);
  // Smart search on the Remitted cards: every word must match somewhere (name, slip #, item, note, amount, receipts).
  const [remQ, setRemQ] = useState("");
  const remRows = useMemo(() => {
    const words = searchWords(remQ);
    return doneLines.flatMap((l, i) => {
      if (!words.length) return [{ l, i }];
      const q = liquidationOf(l);
      const slip = String(l.slip?.number ?? l.receiptNo ?? "");
      const hay = [l.name, slip, slipDigits(slip), q.text, ...q.items.map((it) => it.label + " " + money(it.cents) + " " + (it.cents / 100)),
        money(q.given), String(q.given / 100), money(q.spent), String(q.spent / 100), money(q.sukli), String(q.sukli / 100),
        q.sukli === 0 ? "exact no sukli zero" : "sukli returned", (l.proofs ?? []).length ? "receipt" : "no receipt", `#${i + 1}`].join(" ").toLowerCase();
      return words.every((w) => hay.includes(w)) ? [{ l, i }] : [];
    });
  }, [doneLines, remQ]);
  const remCardsPage = useLocalPage(remRows.length);
  const addExpense = () => {
    setExpFilter("all");
    expPage.goLast();
    pendingFocus.current = `Expense ${expenses.length + 1} name`;
    setExpenses((p) => [...p, newExpense()]);
  };
  const addIncome = () => {
    setIncFilter("all");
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

  const issues: string[] = [];
  const startIssue = readOnly ? "" : startProblem(startingMode, startNote);
  if (startIssue) issues.push(startIssue);
  if (expNoName) issues.push(`${expNoName} expense line(s) have an amount but no name.`);
  if (incNoName) issues.push(`${incNoName} sales line(s) have an amount but no name.`);
  const incPending = incomes.filter((l) => isPendingIncome(l) && l.name.trim() !== "").length;
  if (incPending) issues.push(`${incPending} sale(s) sent out with an estimate are not marked done yet, so they are not counted.`);
  if (expNoSlip) issues.push(`${expNoSlip} expense line(s) have no slip number.`);

  const publish = async () => {
    // Unlike the other checks, the server refuses a sheet without this, so "Submit anyway" is not offered.
    if (startIssue) return void (await dialog.alert({ title: "Starting cash needed", message: startIssue, icon: "wallet" }));
    const go = await dialog.confirm({
      title: "Submit to the admin?",
      message: "You will not be able to edit the sheet unless the admin returns it.",
      details: issues.length ? [`${issues.length} problem(s) are listed under Checks:`, ...issues] : undefined,
      confirmLabel: issues.length ? "Submit anyway" : "Submit",
      icon: "send",
    });
    if (!go) return;
    if (!(await auto.flush())) {
      await dialog.alert({
        title: auto.online ? "Not submitted" : "You are offline",
        message: auto.online ? "The sheet could not be saved yet, so it was not submitted. Check the message at the top." : "Your entries are kept on this device. Submit once the connection is back.",
        icon: "x", danger: true,
      });
      return;
    }
    await onPublish();
  };

  const [settling, setSettling] = useState<number | null>(null);
  const [doneInc, setDoneInc] = useState<number | null>(null);
  const gapOf = (r: IncomeLine) => ((r.estimated ?? "").trim() === "" || isPendingIncome(r) ? 0 : toCents(r.amount) - toCents(r.estimated));
  const frozenInc = (r: IncomeLine) => r.id !== undefined && r.status === "DONE" && r.settledAt !== undefined && r.settledAt !== null;
  const incomeReady = (r: IncomeLine) => r.name.trim() !== "" && (isPendingIncome(r) ? toCents(r.estimated) > 0 : toCents(r.amount) !== 0);
  /** Mark done: the money came back. The server adds it to the totals; the line turns Done and is frozen. */
  const finishIncome = async (amount: string, note: string) => {
    const line = doneInc === null ? null : incomes[doneInc];
    if (!line?.id || !onIncomeDone) return;
    const updated = await onIncomeDone(line.id, amount, note);
    if (!updated) return;
    setDoneInc(null);
    setIncomes((prev) => prev.map((r) => (r.id === updated.id ? { ...r, status: updated.status, amount: shown(updated.amount), estimated: updated.estimated, gapNote: updated.gapNote, settledAt: updated.settledAt } : r)));
  };
  /** A sale with no estimate counts at once; Mark done is still offered to confirm it, attach the receipt and freeze the line. */
  const canConfirmInc = (r: IncomeLine) => (r.estimated ?? "").trim() === "" && r.id !== undefined && r.status === "DONE" && !r.settledAt && toCents(r.amount) > 0;
  const incomeDoneBtn = (r: IncomeLine, i: number) => ((isPendingIncome(r) || canConfirmInc(r)) && onIncomeDone ? (
    <button className="mini done-btn" disabled={!r.id || dirty || busy} title={!r.id || dirty ? "Saving first…" : canConfirmInc(r) ? "Confirm this sale and freeze it" : "The slip is back: count the money"} onClick={() => setDoneInc(i)}><BgIcon name="check" size={44} /><Icon name="check" /><span className="btn-text">Mark done</span></button>
  ) : null);
  const [summary, setSummary] = useState<number | null>(null);
  const apply = async (line: ExpenseLine, input: SettleInput, payback?: { source: string; passcode: string }) => {
    if (!line.id || !onSettle) return;
    setSettling(null);
    const updated = await onSettle(line.id, input);
    if (updated && input.done) clearSettleDraft(line.id); // the typed liquidation is kept until the line is really Done
    slips.reload(); // a slip was just used or freed
    // The person chose to pay the overspend back right away: the line is Done now, so record the payout against it.
    if (updated && input.done && payback && onWithdraw && toCents(input.overspent ?? "0") > 0) {
      const problem = await onWithdraw({ amount: input.overspent!, reason: `Reimbursement: ${line.name.trim() || "expense"}`.slice(0, 191), passcode: payback.passcode, expenseLineId: line.id, source: payback.source });
      if (problem) void dialog.alert({ title: "Marked Done, not paid back yet", message: `${problem} The ₱ ${formatPeso(toCents(input.overspent!))} is still owed. Pay it from "Owed to people" below.`, icon: "x" });
    }
    if (updated) setExpenses((prev) => prev.map((r) => (r.id === updated.id ? { ...r, status: updated.status, returnedAmount: updated.returnedAmount, liquidatedAmount: updated.liquidatedAmount, owed: updated.owed, returnedExcess: updated.returnedExcess, returnNote: updated.returnNote, liquidationRemarks: updated.liquidationRemarks, settledAt: updated.settledAt, settledBy: updated.settledBy, slip: updated.slip, proofs: updated.proofs } : r)));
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
  const incomeReceipt = (r: IncomeLine, i: number, compact: boolean) => (
    <ReceiptAttach proofs={r.proofs ?? []} compact={compact} label={`Sale ${i + 1}`} busy={busy}
      capture={onAttach ? { reportId: report.id, lineId: r.id, onProofs: (p) => setIncomes((prev) => prev.map((x) => (x.id === r.id ? { ...x, proofs: p } : x))) } : undefined}
      ready={!!r.id && !dirty} notReadyReason={toCents(r.amount) === 0 && !r.name.trim() ? "Fill in the line first" : "Saving first…"} />
  );
  /** Slips already typed on the other lines of this sheet: not offered again, and flagged if typed twice. */
  const takenBy = (i: number): ReadonlySet<number> =>
    new Set(expenses.flatMap((e, j) => { const n = j === i ? null : parseSlip(e.receiptNo); return n === null ? [] : [n]; }));
  /** Pumasok na Pera slips already typed on the other sales of this sheet. */
  const takenByIncome = (i: number): ReadonlySet<number> =>
    new Set(incomes.flatMap((l, j) => { const n = j === i ? null : parseSlip(l.slip); return n === null ? [] : [n]; }));
  // Slips are never typed: a line with an amount gets the lowest unused slip the sheet is not already using.
  useEffect(() => {
    if (readOnly || !slips.available) return;
    const needs = expenses.some((r) => r.status !== "DONE" && toCents(r.amount) !== 0 && !r.receiptNo.trim());
    if (!needs) return;
    const used = new Set(expenses.flatMap((e) => { const n = parseSlip(e.receiptNo); return n === null ? [] : [n]; }));
    const free = slips.available.list.filter((n) => !used.has(n));
    let k = 0;
    setExpenses((prev) => prev.map((r) => (r.status !== "DONE" && toCents(r.amount) !== 0 && !r.receiptNo.trim() && k < free.length ? { ...r, receiptNo: formatSlip(free[k++]) } : r)));
  }, [expenses, slips.available, readOnly]);

  const allProblems = problems.length ? problems : issues;

  /** Print or save as PDF. The file name the browser suggests is the sheet's date. */
  const [exporting, setExporting] = useState(false);
  const [preparedBy, setPreparedBy] = useState("");
  const [periodSheets, setPeriodSheets] = useState<ReportDto[] | null>(null);
  const [asking, setAsking] = useState<{ kind: "print" | "pdf"; done: (c: PeriodChoice | null) => void } | null>(null);
  /** Print and PDF both ask what to include (this day, a week, a month) and who prepared it; that name is the one on the paper. */
  const askPeriod = (kind: "print" | "pdf") => new Promise<PeriodChoice | null>((done) => setAsking({ kind, done }));
  const closeAsk = (c: PeriodChoice | null) => { asking?.done(c); setAsking(null); };
  const exportPdf = async () => {
    const c = await askPeriod("pdf");
    if (!c) return;
    setPreparedBy(c.preparedBy);
    setExporting(true);
    try {
      const { from, to } = c.period;
      browserSave(c.scope === "day" ? await api.exportSheetPdf(report.id, c.preparedBy) : await api.exportPeriodPdf(from, to, c.preparedBy), c.scope === "day" ? `finance-sheets-${report.reportDate}.pdf` : `finance-sheets-${from}_to_${to}.pdf`);
      toast.ok("PDF exported. It is kept in the Exports history.");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not export the PDF."); } finally { setExporting(false); }
  };
  const printSheet = async () => {
    const c = await askPeriod("print");
    if (!c) return;
    let sheets: ReportDto[] | null = null;
    if (c.scope === "day") {
      // Save what is on screen first, so the paper and the stored sheet say the same thing. Offline, the print still goes ahead.
      if (!readOnly && (dirty || auto.state === "saving")) await auto.flush();
    } else {
      try { sheets = (await api.sheetsInPeriod(c.period.from, c.period.to)).reports; } catch (e) { toast.error(e instanceof Error ? e.message : "Could not load those sheets."); return; }
      if (!sheets.length) { toast.error("No submitted or approved sheets in that period."); return; }
    }
    flushSync(() => { setPreparedBy(c.preparedBy); setPeriodSheets(sheets); });
    const prev = document.title;
    document.title = c.scope === "day" ? `Finance Report ${report.reportDate}` : `Finance Report ${c.period.from} to ${c.period.to}`;
    const restore = () => { document.title = prev; setPeriodSheets(null); window.removeEventListener("afterprint", restore); };
    window.addEventListener("afterprint", restore);
    window.print();
  };
  const layout = useLayout();
  /* Classic layout: which of the two ledgers is on show (one full-width table at a time) */
  const [ledgerTab, setLedgerTab] = useState<"expenses" | "incomes">("expenses");
  useEffect(() => {
    if (layout !== "cards") return;
    setDeck(buildDeck(expenses, incomes, cashIns, toCents(allowance) !== 0 || startChoice !== null));
    setPos(0);
  }, [layout]); // eslint-disable-line react-hooks/exhaustive-deps
  // An admin's deposit lands on a sheet that is already open: show it, and count it in the Money Remit on screen.
  useEffect(() => {
    if (!readOnly) return;
    const next = seedFields(report, null).cashIns;
    setCashIns(next);
    setDeck((d) => [...d, ...buildDeck([], [], next).filter((c) => !d.some((x) => x.kind === "c" && x.idx === c.idx))]);
  }, [report.cashIns]); // eslint-disable-line react-hooks/exhaustive-deps

  const expensesCard = (
    <section className="card">
      <div className="card-head">
        <h2>Nagastos <small>expenses: money released, pending until the person remits</small></h2>
        {showStatus && (
          <div className="hist-filters exp-filters no-print" role="group" aria-label="Filter expenses by status">
            {([["all", "All"], ["pending", "Pending"], ["overdue", "Overdue"], ["done", "Done"]] as const).map(([id, label]) => (
              <button key={id} className={`hist-chip ${expFilter === id ? "on" : ""}`} aria-pressed={expFilter === id} onClick={() => { setExpFilter(id); expPage.goToPage(1); }}>
                {label} <span>{expenses.filter((r) => expMatch(r, id) && !(id !== "done" && toCents(r.amount) === 0 && r.status === "PENDING" && !r.name.trim())).length}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="scroll">
        <table className="ledger wide">
          <colgroup>
            <col className="c-no" /><col className="c-date" /><col /><col className="c-cat" /><col className="c-ref" /><col className="c-amt" />{showStatus && <col className="c-status" />}<col className="c-x" />
          </colgroup>
          <thead>
            <tr><th className="ctr">#</th><th title="The day the money was released (the sheet's date)">Date</th><th>Name</th><th>Category</th><th title="Cash advance slip number, for example SL-000123">Slip #</th><th className="num">Amount</th>{showStatus && <th className="ctr">Status</th>}<th className="no-print" /></tr>
          </thead>
          <tbody>
            {expRows.length === 0 && <tr><td colSpan={showStatus ? 8 : 7} className="empty-row">No {expFilter} expenses.</td></tr>}
            {expRows.slice(expPage.start, expPage.end).map(({ r, i }) => {
              const warn = toCents(r.amount) !== 0 && !r.name.trim();
              const locked = readOnly || r.status === "DONE";
              return (
                <tr key={r.id ?? `new-${i}`} className={`${warn ? "warn" : ""} ${r.status === "DONE" ? "settled" : showStatus && toCents(r.amount) !== 0 ? "awaiting" : ""}`}
                  title={r.status === "DONE" ? (r.settledAt ? `Done. Remitted; marked done by ${r.settledBy?.name ?? "?"} on ${new Date(r.settledAt).toLocaleString("en-PH")}` : "Done") : toCents(r.amount) !== 0 ? "Pending: waiting for the person to remit" : undefined}>
                  <td className="no">{i + 1}</td>
                  <td className="date-cell"><input type="date" min="2000-01-01" max="2100-12-31" className="date-input" value={r.date || report.reportDate} disabled={locked} onChange={(e) => patch(setExpenses, i, { date: dayValue(e.target.value) })} aria-label={`Expense ${i + 1} date`} title={r.settledAt ? `Remitted ${new Date(r.settledAt).toLocaleDateString("en-PH", { dateStyle: "medium" })}` : "The day this expense happened"} /></td>
                  <td><input value={r.name} disabled={locked} onChange={(e) => patch(setExpenses, i, { name: e.target.value })} onBlur={() => warnOverdue(r)} aria-label={`Expense ${i + 1} name`} /></td>
                  <td>
                    <select value={r.category} disabled={locked} onChange={(e) => patch(setExpenses, i, { category: e.target.value as ExpenseCategory })} aria-label={`Expense ${i + 1} category`}>
                      {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
                    </select>
                  </td>
                  <td><SlipInput value={r.status === "DONE" && r.slip ? r.slip.number : r.receiptNo} disabled available={slips.available} taken={takenBy(i)} label={`Expense ${i + 1} slip number`} onChange={(v) => patch(setExpenses, i, { receiptNo: v })} /></td>
                  <td><input className="num" inputMode="decimal" value={r.amount} disabled={locked} onChange={(e) => patch(setExpenses, i, { amount: cleanAmount(e.target.value) })} aria-label={`Expense ${i + 1} amount`} onKeyDown={enterAdds(i === expenses.length - 1, r.amount, addExpense)} /></td>
                  {showStatus && <td className="status-cell">
                    {r.status === "DONE" ? (
                      <span className="st-ico st-done" role="img" aria-label="Done" title={r.slip ? `Done, slip ${r.slip.number}` : "Done"}><Icon name="approve" size={18} /></span>
                    ) : (() => {
                      const due = toCents(r.amount) !== 0 ? dueState(r.date || report.reportDate) : null;
                      const label = due ? `Pending, ${due.text}` : "Pending";
                      return <span className={`st-ico st-${due ? due.kind : "pending"}`} role="img" aria-label={label} title={label}><Icon name="clock" size={18} /></span>;
                    })()}
                    {r.status === "DONE" && (
                      <button className="mini link no-print" onClick={() => setSummary(i)} title="Liquidation summary: preview this Done slip" aria-label={`Liquidation summary of expense ${i + 1}`}><Icon name="file" /><span className="btn-text">Liquidation summary</span></button>
                    )}
                    {canMarkDone && r.status === "PENDING" && toCents(r.amount) !== 0 && (
                      <button className="mini no-print" disabled={busy || dirty || !r.id} title={!r.id || dirty ? "Saving first…" : "They have remitted"} onClick={() => settle(i, true)} aria-label={`Mark expense ${i + 1} done`}><BgIcon name="check" size={34} /><Icon name="check" /><span className="btn-text">Mark done</span></button>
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
      <Pager page={expPage.page} pageSize={expPage.pageSize} total={expRows.length} onPage={expPage.goToPage} onPageSize={expPage.setPageSize} />
      <div className="ledger-foot no-print">
        {!readOnly ? <button className="ghost" onClick={addExpense}><Icon name="plus" />Add expense</button> : <span />}
        <span>{expenses.length} line(s){showStatus && pendingCount > 0 ? ` · ${pendingCount} pending` : ""}</span>
      </div>
    </section>
  );
  const incomesCard = (
    <section className="card">
      <div className="card-head">
        <h2>Pumasok na Pera <small>sales / money in</small></h2>
        <div className="hist-filters exp-filters no-print" role="group" aria-label="Filter sales by payment or receipt">
          {([["all", "All"], ["CASH", "Cash"], ["GCASH", "GCash"], ["BANK", "Bank"], ["CHEQUE", "Cheque"], ["CREDIT", "Utang"], ["norc", "No receipt"]] as const).map(([id, label]) => (
            <button key={id} className={`hist-chip ${incFilter === id ? "on" : ""}`} aria-pressed={incFilter === id} onClick={() => { setIncFilter(id); incPage.goToPage(1); }}>
              {label} <span>{incomes.filter((r) => incUsed(r) && incMatch(r, id)).length}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="scroll">
        <table className="ledger wider">
          <colgroup>
            <col className="c-no" /><col className="c-date" /><col /><col className="c-area" /><col className="c-vehicle" /><col className="c-pay" /><col className="c-ref" /><col className="c-refr" /><col className="c-est" /><col className="c-amt" /><col className="c-x" />
          </colgroup>
          <thead>
            <tr><th className="ctr">#</th><th title="The day this sale happened">Date</th><th>Name</th><th>Area</th><th>Vehicle</th><th>Payment</th><th title="The Pumasok na Pera slip that went out with this sale">Slip #</th><th title="Receipt for this sale">Receipt</th><th className="num" title="What was expected back with the slip (optional)">Est. ₱</th><th className="num">Amount</th><th className="no-print" /></tr>
          </thead>
          <tbody>
            {incRows.length === 0 && <tr><td colSpan={11} className="empty-row">No sales match this filter.</td></tr>}
            {incRows.slice(incPage.start, incPage.end).map(({ r, i }) => {
              const warn = toCents(r.amount) !== 0 && !r.name.trim();
              return (
                <tr key={i} className={`${warn ? "warn" : ""} ${!(r.paymentType === "CASH" || (r.paymentType === "CHEQUE" && r.chequeInRemit)) ? "noncash" : ""}`}>
                  <td className="no">{i + 1}</td>
                  <td className="date-cell"><input type="date" min="2000-01-01" max="2100-12-31" className="date-input" value={r.date || report.reportDate} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { date: dayValue(e.target.value) })} aria-label={`Sale ${i + 1} date`} /></td>
                  <td><input value={r.name} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { name: e.target.value })} aria-label={`Sale ${i + 1} name`} /></td>
                  <td><input value={r.area} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { area: e.target.value })} aria-label={`Sale ${i + 1} area`} /></td>
                  <td><input value={r.vehicle} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { vehicle: e.target.value })} aria-label={`Sale ${i + 1} vehicle`} /></td>
                  <td>
                    <select value={r.paymentType} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { paymentType: e.target.value as PaymentType })} aria-label={`Sale ${i + 1} payment type`}>
                      {PAYMENT_TYPES.map((p) => <option key={p} value={p}>{PAYMENT_LABEL[p]}</option>)}
                    </select>
                    {r.paymentType === "CHEQUE" && (
                      <>
                        <label className="cheque-remit"><span>Add to expected remit?</span>
                          <select value={r.chequeInRemit ? "yes" : "no"} disabled={readOnly || frozenInc(r)} onChange={(e) => patch(setIncomes, i, { chequeInRemit: e.target.value === "yes" })} aria-label={`Sale ${i + 1} add cheque to expected remit`}>
                            <option value="no">No (record only)</option>
                            <option value="yes">Yes (counts like cash)</option>
                          </select>
                        </label>
                        <small className="cheque-note">{CHEQUE_REMINDER}</small>
                      </>
                    )}
                  </td>
                  <td><SlipInput kind="PUMASOK" value={r.slip} disabled={readOnly} available={pumasokSlips.available} mine={mineSlips} taken={takenByIncome(i)} label={`Sale ${i + 1} slip number`} onChange={(v) => patch(setIncomes, i, { slip: v })} /></td>
                  <td><div className="ref-cell">{incomeReceipt(r, i, true)}</div></td>
                  <td>
                    <input className="num" inputMode="decimal" value={r.estimated} placeholder="optional" disabled={readOnly || frozenInc(r)} onChange={(e) => patch(setIncomes, i, { estimated: cleanAmount(e.target.value) })} aria-label={`Sale ${i + 1} estimated amount`} />
                    {gapOf(r) !== 0 && <input value={r.gapNote} maxLength={191} placeholder={`${gapOf(r) < 0 ? "Short" : "Over"} ₱ ${formatPeso(Math.abs(gapOf(r)))}: why?`} disabled={readOnly || frozenInc(r)} onChange={(e) => patch(setIncomes, i, { gapNote: e.target.value })} aria-label={`Sale ${i + 1} short or over reason`} />}
                  </td>
                  <td>
                    <input className="num" inputMode="decimal" value={r.amount} placeholder={isPendingIncome(r) ? "on Mark done" : ""} disabled={readOnly || isPendingIncome(r) || frozenInc(r)} onChange={(e) => patch(setIncomes, i, { amount: cleanAmount(e.target.value) })} aria-label={`Sale ${i + 1} amount`} onKeyDown={enterAdds(i === incomes.length - 1, r.amount, addIncome)} />
                    {incomeDoneBtn(r, i)}
                  </td>
                  <td className="x no-print">{!readOnly && <button className="rm" title="Remove line" aria-label={`Remove sale ${i + 1}`} onClick={() => removeRow(setIncomes, incomes, newIncome, i)}><Icon name="x" /></button>}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr><td colSpan={9}>Total Benta</td><td className="num">{money(t.totalBenta)}</td><td className="no-print" /></tr>
          </tfoot>
        </table>
      </div>
      <Pager page={incPage.page} pageSize={incPage.pageSize} total={incRows.length} onPage={incPage.goToPage} onPageSize={incPage.setPageSize} />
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
  /** New slip: always the Nagastos / Pumasok choice, whichever card is showing. */
  const goNext = () => setPos(deck.length);
  const goBack = () => setPos(Math.max(0, cur - 1));
  /** A type was chosen: reuse an unused blank line of that type, or start a new one, and bring its card forward. */
  const choose = (kind: Slot["kind"]) => {
    if (kind === "s") {
      pendingFocus.current = "Opening cash";
      setDeck((d) => (d.some((x) => x.kind === "s") ? d : [...d, { kind: "s", idx: 0 }]));
      setPos(deck.length);
      return;
    }
    const list: { name: string; amount: string; status?: string }[] = kind === "e" ? expenses : kind === "i" ? incomes : cashIns;
    const used = new Set(deck.filter((d) => d.kind === kind).map((d) => d.idx));
    let idx = list.findIndex((l, i) => !used.has(i) && isBlankLine(l) && l.status !== "DONE");
    if (idx < 0) {
      idx = list.length;
      if (kind === "e") setExpenses((p) => [...p, newExpense()]);
      else if (kind === "i") setIncomes((p) => [...p, newIncome()]);
      else setCashIns((p) => [...p, newCashIn()]);
    }
    pendingFocus.current = kind === "e" ? `Expense ${idx + 1} name` : kind === "i" ? `Sale ${idx + 1} name` : `Deposit ${idx + 1} from`;
    setDeck((d) => [...d, { kind, idx }]);
    setPos(deck.length);
  };
  const removeSlot = async (p: number) => {
    const { kind, idx } = deck[p];
    const r = kind === "e" ? expenses[idx] : kind === "i" ? incomes[idx] : kind === "c" ? cashIns[idx] : { name: "Starting cash", amount: allowance };
    if ((r.name.trim() || toCents(r.amount) !== 0) && !(await dialog.confirm({
      title: "Remove this slip?", message: r.name.trim() ? `${r.name.trim()} will be taken off this sheet.` : "This slip will be taken off this sheet.",
      confirmLabel: "Remove", danger: true, icon: "x",
    }))) return;
    if (kind === "e") setExpenses((prev) => (prev.length <= 1 ? [newExpense()] : prev.filter((_, n) => n !== idx)));
    else if (kind === "i") setIncomes((prev) => (prev.length <= 1 ? [newIncome()] : prev.filter((_, n) => n !== idx)));
    else if (kind === "c") setCashIns((prev) => prev.filter((_, n) => n !== idx));
    else setAllowance("");
    setDeck((d) => d.filter((_, n) => n !== p).map((x) => (x.kind === kind && x.idx > idx ? { ...x, idx: x.idx - 1 } : x)));
    setPos(Math.min(p, deck.length - 1));
    // A slip with something on it can be brought back. It returns as a new line (the autosave may already have saved the removal).
    if (r.name.trim() || toCents(r.amount) !== 0) toast.action(`${r.name.trim() || "The slip"} was removed.`, "Undo", () => undoRemove(kind, idx, p, r));
  };
  /** Puts a removed slip back where it was, whatever has changed on the sheet since. */
  const undoRemove = (kind: Slot["kind"], idx: number, p: number, line: unknown) => {
    const put = <T extends { name: string; amount: string }>(prev: T[], fresh: T): T[] => {
      if (prev.length === 1 && isBlankLine(prev[0])) return [fresh];
      const at = Math.min(idx, prev.length);
      return [...prev.slice(0, at), fresh, ...prev.slice(at)];
    };
    const wasSole = (list: { name: string; amount: string; estimated?: string }[]) => list.length === 1 && isBlankLine(list[0]);
    if (kind === "s") { setAllowance((line as { amount: string }).amount); setDeck((d) => (d.some((x) => x.kind === "s") ? d : [{ kind: "s", idx: 0 }, ...d])); setPos(0); return; }
    const fresh = { ...(line as Record<string, unknown>), id: undefined } as unknown;
    const solo = kind === "e" ? wasSole(expenses) : kind === "i" ? wasSole(incomes) : false;
    const at = solo ? 0 : kind === "e" ? Math.min(idx, expenses.length) : kind === "i" ? Math.min(idx, incomes.length) : Math.min(idx, cashIns.length);
    if (kind === "e") setExpenses((prev) => put(prev, fresh as ExpenseLine));
    else if (kind === "i") setIncomes((prev) => put(prev, fresh as IncomeLine));
    else setCashIns((prev) => put(prev, fresh as CashInLine));
    setDeck((d) => {
      const shifted = d.map((x) => (x.kind === kind && x.idx >= at && !solo ? { ...x, idx: x.idx + 1 } : x));
      const without = solo ? shifted.filter((x) => !(x.kind === kind && x.idx === 0)) : shifted;
      return [...without.slice(0, p), { kind, idx: at }, ...without.slice(p)];
    });
    setPos(p);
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
      {readOnly
        ? <button className="req-ok" disabled title="This sheet is locked (submitted or approved), so new slips cannot be added. Use History to open any slip."><Icon name="plus" />New slip</button>
        : <button className="req-ok" disabled={!ready} title={ready ? "Start a new slip: choose Nagastos or Pumasok" : "Fill in the required fields first (name, slip # and amount for Nagastos)"} onClick={goNext}><Icon name="plus" />New slip</button>}
    </div>
  );
  const expenseSlip = (r: ExpenseLine, i: number, p: number) => {
    const warn = toCents(r.amount) !== 0 && !r.name.trim();
    const locked = readOnly || r.status === "DONE";
    return (
      <article key={`e-${r.id ?? i}`} className={`req-slip ${p === cur ? "" : "is-off"} ${warn ? "warn" : ""} ${r.status === "DONE" ? "settled" : showStatus && toCents(r.amount) !== 0 ? "awaiting" : ""}`}
        title={r.status === "DONE" && r.settledAt ? `Done. Remitted; marked done by ${r.settledBy?.name ?? "?"} on ${new Date(r.settledAt).toLocaleString("en-PH")}` : undefined}>
        {slipHead("NAGASTOS SLIP", <SlipInput value={r.status === "DONE" && r.slip ? r.slip.number : r.receiptNo} disabled available={slips.available} taken={takenBy(i)} label={`Expense ${i + 1} slip number`} onChange={(v) => patch(setExpenses, i, { receiptNo: v })} />, "Slip # *")}
        <label className="req-line"><span>Date</span><input type="date" min="2000-01-01" max="2100-12-31" value={r.date || report.reportDate} disabled={locked} onChange={(e) => patch(setExpenses, i, { date: dayValue(e.target.value) })} aria-label={`Expense ${i + 1} date`} title={r.settledAt ? `Remitted ${new Date(r.settledAt).toLocaleDateString("en-PH", { dateStyle: "medium" })}` : "The day this expense happened"} /></label>
        <label className="req-line"><span>Name</span><input value={r.name} disabled={locked} onChange={(e) => patch(setExpenses, i, { name: e.target.value })} onBlur={() => warnOverdue(r)} aria-label={`Expense ${i + 1} name`} /></label>
        <label className="req-line"><span>Category</span>
          <select value={r.category} disabled={locked} onChange={(e) => patch(setExpenses, i, { category: e.target.value as ExpenseCategory })} aria-label={`Expense ${i + 1} category`}>
            {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
          </select>
        </label>
        <label className="req-line"><span>Amount ₱</span><input className="num" inputMode="decimal" value={r.amount} disabled={locked} onChange={(e) => patch(setExpenses, i, { amount: cleanAmount(e.target.value) })} aria-label={`Expense ${i + 1} amount`} onKeyDown={(e) => { if (e.key === "Enter" && expenseReady(r, i)) { e.preventDefault(); goNext(); } }} /></label>
        {showStatus && <footer className="req-foot">
          <span className={`chip ${r.status === "DONE" ? "approved" : "draft"}`}>{r.status === "DONE" ? "Done" : "Pending"}</span>
          {r.status === "PENDING" && toCents(r.amount) !== 0 && <DueBadge date={r.date || report.reportDate} />}
          {r.status === "DONE" && <Receipts line={r} />}
          <span className="req-actions no-print">
            {r.status === "DONE" && <button className="mini" onClick={() => setSummary(i)} title="Preview the liquidation of this Done slip" aria-label={`Liquidation summary of expense ${i + 1}`}><Icon name="file" />Liquidation summary</button>}
            {canMarkDone && r.status === "PENDING" && toCents(r.amount) !== 0 && (
              <button className="mini" disabled={busy || dirty || !r.id} title={!r.id || dirty ? "Saving first…" : "They have remitted"} onClick={() => settle(i, true)} aria-label={`Mark expense ${i + 1} done`}><BgIcon name="check" size={34} /><Icon name="check" />Mark done</button>
            )}
            {onSettle && r.id && r.status === "DONE" && (
              <button className="mini" disabled={busy} onClick={() => settle(i, false)} title="This slip is locked. Edit puts it back to Pending (a reason is recorded) so it can be changed, then Mark done again." aria-label={`Edit expense ${i + 1}: put back to pending`}><Icon name="undo" />Edit</button>
            )}
          </span>
        </footer>}
        {slipNav(locked || expenseReady(r, i), p, locked ? undefined : () => removeSlot(p))}
      </article>
    );
  };
  const incomeSlip = (r: IncomeLine, i: number, p: number) => {
    const warn = toCents(r.amount) !== 0 && !r.name.trim();
    return (
      <article key={`i-${i}`} className={`req-slip ${p === cur ? "" : "is-off"} ${warn ? "warn" : ""} ${!(r.paymentType === "CASH" || (r.paymentType === "CHEQUE" && r.chequeInRemit)) ? "noncash" : ""}`}>
        {slipHead("PUMASOK SLIP", <SlipInput kind="PUMASOK" value={r.slip} disabled={readOnly} available={pumasokSlips.available} mine={mineSlips} taken={takenByIncome(i)} label={`Sale ${i + 1} slip number`} onChange={(v) => patch(setIncomes, i, { slip: v })} />, "Slip #")}
        <label className="req-line"><span>Date</span><input type="date" min="2000-01-01" max="2100-12-31" value={r.date || report.reportDate} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { date: dayValue(e.target.value) })} aria-label={`Sale ${i + 1} date`} /></label>
        <label className="req-line"><span>Name</span><input value={r.name} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { name: e.target.value })} aria-label={`Sale ${i + 1} name`} /></label>
        <label className="req-line"><span>Area</span><input value={r.area} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { area: e.target.value })} aria-label={`Sale ${i + 1} area`} /></label>
        <label className="req-line"><span>Vehicle</span><input value={r.vehicle} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { vehicle: e.target.value })} aria-label={`Sale ${i + 1} vehicle`} /></label>
        <label className="req-line"><span>Payment</span>
          <select value={r.paymentType} disabled={readOnly} onChange={(e) => patch(setIncomes, i, { paymentType: e.target.value as PaymentType })} aria-label={`Sale ${i + 1} payment type`}>
            {PAYMENT_TYPES.map((x) => <option key={x} value={x}>{PAYMENT_LABEL[x]}</option>)}
          </select>
        </label>
        {r.paymentType === "CHEQUE" && (
          <>
            <label className="req-line"><span>Add to expected remit?</span>
              <select value={r.chequeInRemit ? "yes" : "no"} disabled={readOnly || frozenInc(r)} onChange={(e) => patch(setIncomes, i, { chequeInRemit: e.target.value === "yes" })} aria-label={`Sale ${i + 1} add cheque to expected remit`}>
                <option value="no">No (record only)</option>
                <option value="yes">Yes (counts like cash)</option>
              </select>
            </label>
            <p className="cheque-note">{CHEQUE_REMINDER}</p>
          </>
        )}
        <label className="req-line"><span>Estimated ₱</span><input className="num" inputMode="decimal" value={r.estimated} placeholder="optional" disabled={readOnly || frozenInc(r)} onChange={(e) => patch(setIncomes, i, { estimated: cleanAmount(e.target.value) })} aria-label={`Sale ${i + 1} estimated amount`} /></label>
        {gapOf(r) !== 0 && !isPendingIncome(r) && <label className="req-line"><span>{gapOf(r) < 0 ? "Short" : "Over"} ₱ {formatPeso(Math.abs(gapOf(r)))}</span><input value={r.gapNote} maxLength={191} placeholder="Why? (required)" disabled={readOnly || frozenInc(r)} onChange={(e) => patch(setIncomes, i, { gapNote: e.target.value })} aria-label={`Sale ${i + 1} short or over reason`} /></label>}
        <label className="req-line"><span>Amount ₱</span><input className="num" inputMode="decimal" value={r.amount} placeholder={isPendingIncome(r) ? "on Mark done" : ""} disabled={readOnly || isPendingIncome(r) || frozenInc(r)} onChange={(e) => patch(setIncomes, i, { amount: cleanAmount(e.target.value) })} aria-label={`Sale ${i + 1} amount`} onKeyDown={(e) => { if (e.key === "Enter" && incomeReady(r)) { e.preventDefault(); goNext(); } }} /></label>
        {(isPendingIncome(r) || canConfirmInc(r)) && !readOnly && onIncomeDone ? <div className="req-line pend-line">{incomeDoneBtn(r, i)}</div> : (r.proofs?.length ?? 0) > 0 ? <div className="req-line pend-line"><ReceiptAttach proofs={r.proofs ?? []} ready={false} notReadyReason="" label={`Sale ${i + 1}`} /></div> : null}
        {slipNav(readOnly || incomeReady(r), p, readOnly ? undefined : () => removeSlot(p))}
      </article>
    );
  };
  const startPicker = (
    <StartingCashChoice mode={startingMode} from={report.startingFrom} allowance={allowance} note={startNote} disabled={readOnly}
      onChoose={chooseStart} onAllowance={setAllowance} onNote={setStartNote} onEnter={goNext} />
  );
  const startSlip = (p: number) => (
    <article key="s" className={`req-slip ${p === cur ? "" : "is-off"}`}>
      {slipHead("STARTING CASH", startingMode === "CARRIED" ? "Carried" : startingMode === "PROVISIONAL" ? "Provisional" : startingMode === "OPEN" ? "Opening" : startingMode === "MANUAL" ? "Typed" : "Choose", "")}
      {startPicker}
      {slipNav(startReady, p, readOnly || (startingMode !== "OPEN" && startingMode !== "CHOOSE") ? undefined : () => removeSlot(p))}
    </article>
  );
  const cashInSlip = (c: CashInLine, i: number, p: number) => (
    <article key={`c-${i}`} className={`req-slip ${p === cur ? "" : "is-off"} ${toCents(c.amount) !== 0 && !c.name.trim() ? "warn" : ""}`}>
      {slipHead("DEPOSIT SLIP", i + 1)}
      <label className="req-line"><span>From</span><input value={c.name} disabled onChange={(e) => patch(setCashIns, i, { name: e.target.value })} aria-label={`Deposit ${i + 1} from`} /></label>
      <label className="req-line"><span>Note</span><input value={c.note} maxLength={191} disabled onChange={(e) => patch(setCashIns, i, { note: e.target.value })} aria-label={`Deposit ${i + 1} note`} /></label>
      <label className="req-line"><span>Amount ₱</span><input className="num" inputMode="decimal" value={c.amount} disabled onChange={(e) => patch(setCashIns, i, { amount: cleanAmount(e.target.value) })} aria-label={`Deposit ${i + 1} amount`} onKeyDown={(e) => { if (e.key === "Enter" && lineReady(c)) { e.preventDefault(); goNext(); } }} /></label>
      {slipNav(readOnly || lineReady(c), p, undefined)}
    </article>
  );
  const historyItems: HistItem[] = layout !== "cards" ? [] : deck.map((d, p) => {
    if (d.kind === "e") {
      const r = expenses[d.idx];
      return { date: r.date || report.reportDate, p, kind: "e", status: r.status === "DONE" ? "done" : "pending", late: r.status !== "DONE" && toCents(r.amount) !== 0 && dueState(r.date || report.reportDate).kind === "late", name: r.name, slip: r.status === "DONE" && r.slip ? r.slip.number : r.receiptNo, amount: money(toCents(r.amount)), sub: CATEGORY_LABEL[r.category], extra: "", canRemove: !readOnly && r.status !== "DONE" };
    }
    if (d.kind === "c") {
      const c = cashIns[d.idx];
      return { date: report.reportDate, p, kind: "c", status: "cash", late: false, name: c.name, slip: "", amount: money(toCents(c.amount)), sub: c.note, extra: "", canRemove: false };
    }
    if (d.kind === "s") return { date: report.reportDate, p, kind: "s", status: "cash", late: false, name: "Starting cash", slip: "", amount: money(t.allowance), sub: startingMode === "OPEN" ? "Opening cash" : startingMode === "MANUAL" ? "Typed by the encoder" : "From the previous day", extra: "" };
    const r = incomes[d.idx];
    return { date: r.date || report.reportDate, p, kind: "i", status: "sale", late: false, name: r.name, slip: "", amount: money(toCents(r.amount)), sub: [r.area, r.vehicle, PAYMENT_LABEL[r.paymentType]].filter(Boolean).join(" · "), extra: r.ref, pend: isPendingIncome(r) || canConfirmInc(r), canRemove: !readOnly && !frozenInc(r) };
  });
  const deckCard = layout !== "cards" ? null : (
    <section className="input-card deck" aria-label="Input">
      <div className="deck-stack">
        <div className="deck-front">
          {deck.map((d, p) => (d.kind === "e" ? expenseSlip(expenses[d.idx], d.idx, p) : d.kind === "i" ? incomeSlip(incomes[d.idx], d.idx, p) : d.kind === "c" ? cashInSlip(cashIns[d.idx], d.idx, p) : startSlip(p)))}
          {onChooser && (
            <article className="req-slip chooser no-print">
              {slipHead("NEW SLIP", deck.length + 1)}
              <div className="ghost-lines" aria-hidden="true">{["Name", "Category", "Slip #", "Amount ₱"].map((l) => <div key={l} className="req-line"><span>{l}</span><i /></div>)}</div>
              <div className="chooser-dialog" role="dialog" aria-label="What type of slip is this?">
                {readOnly ? <p className="muted">Nothing more was entered on this sheet.</p> : (
                  <>
                    <div className="chooser-box">
                      <button onClick={() => choose("e")}><span className="ch-ico" aria-hidden="true"><Icon name="receipt" size={64} /></span>Nagastos?</button>
                      <button onClick={() => choose("i")}><span className="ch-ico" aria-hidden="true"><Icon name="trend" size={64} /></span>Pumasok?</button>
                      {!deck.some((d) => d.kind === "s") && <button onClick={() => choose("s")}><span className="ch-ico" aria-hidden="true"><Icon name="wallet" size={64} /></span>Starting cash?</button>}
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
        <div className="dt-stat gastos"><small>Total Gastos</small><strong>{money(t.totalGastos)}</strong>{showStatus && <em title={`Done ${money(doneCents)}`}>Pending {money(pendingCents)}</em>}</div>
        <div className="dt-stat benta"><small>Total Benta</small><strong>{money(t.totalBenta)}</strong></div>
        {t.cashIn !== 0 && <div className="dt-stat deposit"><small>Deposit</small><strong>{money(t.cashIn)}</strong></div>}
        <div className="dt-count"><strong>{deck.length}</strong> slip(s){showStatus && pendingCount > 0 ? <> · <b>{pendingCount}</b> pending</> : ""}</div>
      </div>
    </section>
  );
  // Cards layout: each returned sukli is a small card, never a table row.
  const remittedCards = (
    <section className="card remitted-card">
      <h2>Remitted <small>sukli returned from Nagastos</small></h2>
      {doneLines.length > 0 && <input className="hist-search" type="search" value={remQ} onChange={(e) => setRemQ(e.target.value)} placeholder="Search name, slip #, item, amount…" aria-label="Search remitted cards" />}
      {doneLines.length === 0 ? (
        <p className="muted small hist-empty">Nothing returned yet. A person appears here when their Nagastos line is marked Done.</p>
      ) : (
        <ol className="rem-list">
          {remRows.length === 0 && <li className="muted small hist-empty">No card matches.</li>}
          {remRows.slice(remCardsPage.start, remCardsPage.end).map(({ l, i }) => (
            <li key={l.id ?? i} className="rem-item">
              {(() => { const q = liquidationOf(l); const open = remOpen[i] ?? i === 0; return (
                <>
                  <button type="button" className="rem-toggle" aria-expanded={open} onClick={() => setRemOpen((m) => ({ ...m, [i]: !open }))}>
                    <span className="hist-top"><strong>{l.name.trim() || "(no name)"}</strong><b title="Sukli returned">{q.sukli === 0 ? "-" : money(q.sukli)}</b><span className={`rem-chev ${open ? "open" : ""}`} aria-hidden="true">▾</span></span>
                  </button>
                  <span className="liq-line"><span>Given <strong>{money(q.given)}</strong></span><span>Spent <strong>{money(q.spent)}</strong></span><span>Sukli <strong>{money(q.sukli)}</strong></span>{q.owed > 0 && <span className="owed-tag">Reimburse <strong>{money(q.owed)}</strong></span>}</span>
                  {open && <>
                  {q.items.length > 0 && <ul className="liq-spent">{q.items.map((it, k) => <li key={k}><span>{it.label}</span><b>{money(it.cents)}</b></li>)}</ul>}
                  {q.text && <span className="muted small">{q.text}</span>}
                  <span className="hist-sub">
                    {(l.slip?.number ?? l.receiptNo) && <span className="slip-tag">{l.slip?.number ?? l.receiptNo}</span>}
                    <ReceiptButtons proofs={l.proofs ?? []} />
                    <span className="hist-no">#{i + 1}</span>
                  </span>
                  </>}
                </>
              ); })()}
            </li>
          ))}
        </ol>
      )}
      <p className="rem-total"><span>Given <strong>{money(doneLines.reduce((n, l) => n + liquidationOf(l).given, 0))}</strong></span><span>Spent <strong>{money(doneLines.reduce((n, l) => n + liquidationOf(l).spent, 0))}</strong></span><span>Sukli <strong>{money(t.totalRemitted)}</strong></span></p>
      <Pager page={remCardsPage.page} pageSize={remCardsPage.pageSize} total={remRows.length} onPage={remCardsPage.goToPage} onPageSize={remCardsPage.setPageSize} />
    </section>
  );
  const remittedCard = (
    <section className="card remitted-card">
      <h2>Remitted <small>sukli returned from Nagastos</small></h2>
      <div className="scroll">
        <table className="ledger remitted">
          <colgroup><col className="c-no" /><col /><col className="c-ref" /><col className="c-remarks" /><col className="c-ref" /><col className="c-amt" /></colgroup>
          <thead>
            <tr><th className="ctr">#</th><th>Name</th><th title="Cash advance slip number, for example SL-000123">Slip #</th><th>Remarks</th><th>Receipt</th><th className="num">Amount</th></tr>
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
  // Starting cash now comes in as a line in Pumasok na Pera. An older sheet that still has an Allowance keeps showing it, so no figure is hidden.
  const hasAllowance = toCents(allowance) !== 0;
  // Starting cash: carried from the previous approved day, or typed once on the very first sheet.
  const startCard = (
    <section className="card start-card">
      <h2>Starting cash <small>{startingMode === "OPEN" ? "opening cash, entered once" : "chosen each day"}</small></h2>
      {startPicker}
    </section>
  );
  // Cash that came in but is not a sale (a float or a top-up). It counts toward the remit, not Total Benta.
  const cashInCard = (
    <section className="card cashin-card">
      <h2>Deposit <small>float or top-up, added by the admin</small></h2>
      {cashIns.length === 0 && <p className="muted small">Nothing yet.</p>}
      <ul className="cashin-list">
        {cashIns.map((c, i) => (
          <li key={i}>
            <input placeholder="From (e.g. Admin float)" maxLength={191} value={c.name} disabled aria-label={`Deposit ${i + 1} from`} onChange={(e) => patch(setCashIns, i, { name: e.target.value })} />
            <input className="num" inputMode="decimal" placeholder="0.00" value={c.amount} disabled aria-label={`Deposit ${i + 1} amount`} onChange={(e) => patch(setCashIns, i, { amount: cleanAmount(e.target.value) })} />
            <input className="cashin-note" placeholder="Note (optional)" maxLength={191} value={c.note} disabled aria-label={`Deposit ${i + 1} note`} onChange={(e) => patch(setCashIns, i, { note: e.target.value })} />
            {(c.by || c.at) && <small className="cashin-when muted">{c.by ? `by ${c.by}` : ""}{c.by && c.at ? " · " : ""}{depositWhen(c.at, report.reportDate)}</small>}
          </li>
        ))}
      </ul>
      <p className="cashin-total">Total deposit <strong>{money(t.cashIn)}</strong></p>
    </section>
  );
  const cashCard = (
    <section className="card cash-card">
      <h2>Cash summary</h2>
      <dl className="sum">
        {hasAllowance && <div><dt>Starting cash</dt><dd>{money(t.allowance)}</dd></div>}
        <div><dt>Total Benta (all sales)</dt><dd>{money(t.totalBenta)}</dd></div>
        <div className="sub"><dt>less: not cash (GCash / bank / cheque / utang)</dt><dd>- {money(t.nonCashBenta)}</dd></div>
        <div><dt>Cash Benta</dt><dd>{money(t.cashBenta)}</dd></div>
        {cashIns.filter((c) => toCents(c.amount) !== 0).map((c, i) => <div className="dep" key={i}><dt>plus: {depositLabel(c.by, c.at, report.reportDate)}</dt><dd>+ {money(toCents(c.amount))}</dd></div>)}
        <div className="rule"><dt>Cash available</dt><dd>{money(t.cashAvailable + t.cashIn)}</dd></div>
        <div><dt>less: Total Gastos</dt><dd>- {money(t.totalGastos)}</dd></div>
        <div className="sub"><dt>of which Gas</dt><dd>{money(t.byCategory.GAS)}</dd></div>
        {showStatus && <div className="sub"><dt>of which still Pending (not yet remitted)</dt><dd>{money(pendingCents)}</dd></div>}
        {showStatus && <div><dt>plus: Sukli returned (see Remitted)</dt><dd>+ {money(t.totalRemitted)}</dd></div>}
        {withdrawnByRole(report.withdrawals).map((w) => <div key={w.role}><dt>less: Withdrawn by {w.role === "ADMIN" ? "Admin" : "Encoder"}</dt><dd>- {money(w.cents)}</dd></div>)}
        {report.receivedCash === null
          ? <div className="big"><dt>MONEY REMIT (expected)</dt><dd>{money(t.moneyRemit)}</dd></div>
          : <>
              <div className="sub"><dt>Expected</dt><dd>{money(t.moneyRemit)}</dd></div>
              <div className="sub"><dt>Over / short</dt><dd>{toCents(report.variance ?? "0") > 0 ? "+ " : ""}{money(toCents(report.variance ?? "0"))}</dd></div>
              <div className="big"><dt>MONEY REMIT (received)</dt><dd>{money(toCents(report.receivedCash))}</dd></div>
            </>}
      </dl>
      {report.receivedCash !== null && <p className="muted small">{report.varianceNote}</p>}
      <WithdrawPanel withdrawals={report.withdrawals} maxCents={report.status === "APPROVED" && report.receivedCash !== null ? toCents(report.receivedCash) : t.moneyRemit} onWithdraw={onWithdraw} onVoid={onVoidWithdrawal} onCashIn={onCashIn} />
      <label className="remarks">
        Remarks
        <textarea rows={3} value={remarks} disabled={readOnly} onChange={(e) => setRemarks(e.target.value)} />
      </label>
    </section>
  );

  return (
    <div className="fr">
      {summary !== null && expenses[summary] && <LiquidationDialog line={expenses[summary]} date={expenses[summary].date || report.reportDate} onClose={() => setSummary(null)} />}
      {settling !== null && onSettle && (
        <SettleDialog name={expenses[settling].name} amount={expenses[settling].amount} busy={busy} onCancel={() => setSettling(null)} defaultSlip={expenses[settling].receiptNo} reportId={report.id} lineId={expenses[settling].id!} proofs={expenses[settling].proofs ?? []} onProofs={(p) => setExpenses((prev) => prev.map((r) => (r.id === expenses[settling].id ? { ...r, proofs: p } : r)))} payFrom={onWithdraw ? { maxCents: toCents(report.totals.moneyRemit) } : undefined} onConfirm={(returned, note, slip, remarks, overspent, payback) => apply(expenses[settling], { done: true, returned, overspent, note, slip, remarks }, payback)} />
      )}

      {/* ---------- One panel: back link and Checks on top, the sheet actions below (screen only) ---------- */}
      <div className="fr-panel no-print">
        <div className="fr-top">
          {back}
          {!readOnly && (
            <section className={`checks compact ${allProblems.length === 0 ? "ok" : ""}`} aria-live="polite">
              <strong>Checks</strong>
              {allProblems.length === 0 ? <span>Nothing missing. Ready to submit.</span> : <ul>{allProblems.map((m) => <li key={m}>{m}</li>)}</ul>}
            </section>
          )}
        </div>
        <div className="fr-actionbar">
          <div className="fr-status">
            <span className={`chip ${report.status.toLowerCase()}`}>{statusLabel(report.status)}</span>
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
            {onHistory && <button className="ghost dark" onClick={onHistory}><span className="bg-ico" aria-hidden="true"><Icon name="history" size={44} /></span><Icon name="history" />History</button>}
            {user?.role === "ENCODER" && <Link to="/forms" className="slips-btn" title="Blank no-receipt forms"><span className="bg-ico" aria-hidden="true"><Icon name="file" size={44} /></span>Forms</Link>}
            <Link to={user?.role === "ADMIN" ? "/admin/slips" : "/slips"} className="slips-btn" title="Cash advance slips"><span className="bg-ico" aria-hidden="true"><Icon name="slip" size={44} /></span>Slips</Link>
            <button className="ghost dark" onClick={printSheet} title="Opens the print dialog. Choose Save as PDF there for a file."><span className="bg-ico" aria-hidden="true"><Icon name="print" size={44} /></span><Icon name="print" />Print</button>
            <button className="ghost dark" disabled={exporting} aria-busy={exporting} onClick={() => void exportPdf()} title="Downloads the sheet with its tables as a PDF and records it in the Exports history."><span className="bg-ico" aria-hidden="true"><Icon name="download" size={44} /></span><Icon name="download" />Export PDF</button>
            {!readOnly && (
              <>
                <button className="ghost dark" disabled={busy || !dirty || auto.state === "saving"} onClick={() => void auto.flush()}><span className="bg-ico" aria-hidden="true"><Icon name="save" size={44} /></span>{auto.state === "saving" ? <Spinner /> : <Icon name="save" />}Save now</button>
                <button disabled={busy} aria-busy={busy} onClick={publish}><span className="bg-ico" aria-hidden="true"><Icon name="send" size={44} /></span>{busy ? <Spinner /> : <Icon name="send" />}Submit</button>
              </>
            )}
          </div>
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

      {doneInc !== null && incomes[doneInc]?.id && <IncomeDoneDialog name={incomes[doneInc].name} estimated={incomes[doneInc].estimated} confirmOnly={canConfirmInc(incomes[doneInc]) ? incomes[doneInc].amount : undefined} reportId={report.id} lineId={incomes[doneInc].id!} proofs={incomes[doneInc].proofs ?? []} onProofs={(p) => setIncomes((prev) => prev.map((r) => (r.id === incomes[doneInc].id ? { ...r, proofs: p } : r)))} onClose={() => setDoneInc(null)} onConfirm={finishIncome} />}

      {asking && <PeriodDialog title={asking.kind === "print" ? "Print" : "Export PDF"} icon={asking.kind === "print" ? "print" : "download"} sheetDate={report.reportDate} initialName={preparedBy || report.preparedBy.name} onChoose={closeAsk} onClose={() => closeAsk(null)} />}

      {periodSheets ? <PrintPeriod reports={periodSheets} preparedBy={preparedBy} /> : <PrintSheet preparedBy={preparedBy} report={report} branch={branch} timeStart={timeStart} timeEnd={timeEnd} otApproved={otApproved} otBy={otBy} expenses={expenses} incomes={incomes} cashIns={cashIns} totals={t} remarks={remarks} showStatus={showStatus} pendingCents={pendingCents} />}

      <div className="fr-sheet">
      <RowPeek />
        {layout === "cards" ? (
          <div className={`cards-layout ${showStatus ? "" : "no-remit"}`}>
            {deckCard}
            {showStatus && <div className="cards-remitted">{remittedCards}</div>}
            <div className="cards-cash">{cashCard}</div>
            <HistoryCards withStatus={showStatus} items={historyItems} current={cur} onPick={setPos} onAudit={onHistory} onRemove={removeSlot} />
            <div className="cards-sign">{signoffCard}</div>
          </div>
        ) : (
          <>
            {/* Side by side on wide screens, stacked on narrow ones (see .ledgers in the CSS) */}
            <div className="ledger-tabs" data-active={ledgerTab} role="tablist" aria-label="Sheet tables">
              {([["expenses", "Nagastos", expenses.length], ["incomes", "Pumasok na Pera", incomes.length]] as const).map(([id, label, n]) => (
                <button key={id} type="button" role="tab" id={`ledger-tab-${id}`} aria-selected={ledgerTab === id} aria-controls="ledger-panel" className={ledgerTab === id ? "on" : ""} onClick={() => setLedgerTab(id)}>
                  {label} <span className="ledger-tab-n">{n}</span>
                </button>
              ))}
            </div>
            <div className="ledgers single" id="ledger-panel" role="tabpanel" aria-labelledby={`ledger-tab-${ledgerTab}`}>
              {ledgerTab === "expenses" ? expensesCard : incomesCard}
            </div>
            <div className="ledgers pair">
              {startCard}
              {cashInCard}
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
