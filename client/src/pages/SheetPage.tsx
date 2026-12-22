import { useCallback, useEffect, useState } from "react";
import { Icon } from "../Icon";
import { Link, useParams } from "react-router-dom";
import { ApiError, NetworkError, api } from "../api";
import { useAuth } from "../auth";
import { useToast } from "../Toaster";
import { useDialog } from "../Dialogs";
import { FinanceReport, type AutosaveReply } from "../FinanceReport";
import { recallReport, rememberReport } from "../lib/draftStore";
import { ACTION_LABEL } from "../lib/auditLabels";
import { cleanAmount, formatPeso, toCents } from "../lib/money";
import type { AuditEvent, ExpenseLine, IncomeLine, ReportDto, SavePayload, SettleInput } from "../types";
import { PageLoader, Spinner } from "../Loader";

function History({ id, version, onClose }: { id: number; version: string; onClose: () => void }) {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  useEffect(() => {
    api.audit(id).then((r) => setEvents(r.events)).catch(() => setEvents([]));
  }, [id, version]);
  // Saves are routine noise; the sign-off trail is what an auditor reads.
  const trail = events.filter((e) => e.action !== "SAVE");
  return (
    <div className="drawer-back no-print" onClick={onClose}>
    <section className="card history drawer" role="dialog" aria-label="History" onClick={(e) => e.stopPropagation()}>
      <div className="drawer-head"><h2>History</h2><button className="ghost dark" onClick={onClose}><Icon name="x" />Close</button></div>
      {trail.length === 0 ? <p className="empty">No activity yet.</p> : (
        <ol>
          {trail.map((e) => (
            <li key={e.id}>
              <strong>{ACTION_LABEL[e.action] ?? e.action}</strong> by {e.by}
              <span className="muted"> · {new Date(e.at).toLocaleString("en-PH")}</span>
              {typeof e.detail?.name === "string" && <div className="muted small">{e.detail.name}{typeof e.detail.amount === "string" ? ` · ₱${e.detail.amount}` : ""}</div>}
              {typeof e.detail?.reason === "string" && <div className="reason">“{e.detail.reason}”</div>}
            </li>
          ))}
        </ol>
      )}
    </section>
    </div>
  );
}

function ReviewBar({ report, busy, run }: { report: ReportDto; busy: boolean; run: (fn: () => Promise<ReportDto>) => void }) {
  const { user } = useAuth();
  const dialog = useDialog();
  const [reason, setReason] = useState("");
  // Follows the expected amount (a deposit or withdrawal moves it) until the admin types what was counted.
  const [typed, setReceived] = useState<string | null>(null);
  const received = typed ?? report.totals.moneyRemit;
  // Which button was pressed, so only that one shows the spinner while the sheet is busy.
  const [acting, setActing] = useState<"approve" | "return" | "reopen" | null>(null);
  const spin = (which: NonNullable<typeof acting>, icon: "approve" | "back" | "reopen") => (busy && acting === which ? <Spinner /> : <Icon name={icon} />);
  const own = user?.id === report.preparedBy.id;
  const gap = toCents(received) - toCents(report.totals.moneyRemit);

  if (report.status === "PUBLISHED") {
    return (
      <section className="card review no-print">
        <h2>Review</h2>
        {own && <p className="form-error">You prepared this sheet, so someone else has to approve it.</p>}
        <label className="field">
          <span>Cash received (expected ₱ {formatPeso(toCents(report.totals.moneyRemit))})</span>
          <input className="num" inputMode="decimal" value={received} onChange={(e) => setReceived(cleanAmount(e.target.value))} aria-label="Cash received" />
          {gap !== 0 && <small className="muted">{gap < 0 ? "Short" : "Over"} by ₱ {formatPeso(Math.abs(gap))}. The report records the reason automatically.</small>}
        </label>
        <label className="field">
          <span>Reason (required to send it back)</span>
          <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <div className="review-actions">
          <button disabled={busy || own} aria-busy={busy && acting === "approve"} onClick={async () => { if (await dialog.confirm({ title: "Approve this sheet?", message: "It becomes final. To change it later you must reopen it with a reason.", confirmLabel: "Approve", icon: "approve" })) { setActing("approve"); run(() => api.approve(report.id, received).then((r) => r.report)); } }}>{spin("approve", "approve")}Approve</button>
          <button className="danger" disabled={busy || reason.trim().length < 3} aria-busy={busy && acting === "return"} onClick={() => { setActing("return"); run(() => api.sendBack(report.id, reason).then((r) => r.report)); }}>{spin("return", "back")}Return to encoder</button>
        </div>
      </section>
    );
  }
  if (report.status === "APPROVED") {
    return (
      <section className="card review no-print">
        <h2>Approved</h2>
        <p className="muted small">This sheet is final. To correct it, reopen it with a reason; the change is recorded in the history.</p>
        <label className="field">
          <span>Reason for reopening</span>
          <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <div className="review-actions">
          <button className="danger" disabled={busy || reason.trim().length < 3} aria-busy={busy && acting === "reopen"} onClick={() => { setActing("reopen"); run(() => api.reopen(report.id, reason).then((r) => r.report)); }}>{spin("reopen", "reopen")}Reopen</button>
        </div>
      </section>
    );
  }
  return null;
}

export function SheetPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const [report, setReport] = useState<ReportDto | null>(null);
  const [error, setError] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  // True when the sheet on screen is the copy kept on this device because the server could not be reached.
  const [offlineCopy, setOfflineCopy] = useState(false);

  const isAdmin = user?.role === "ADMIN";
  const base = isAdmin ? "/admin" : "/reports";

  useEffect(() => {
    let live = true; // a slow answer for a sheet already left must not replace the one on screen
    setReport(null);
    setError("");
    setProblems([]);
    const uid = user?.id ?? 0;
    api.get(Number(id))
      .then((r) => { if (!live) return; setReport(r.report); setOfflineCopy(false); rememberReport(uid, r.report); })
      .catch((e: Error) => {
        if (!live) return;
        // No connection: open the last copy kept on this device, so work can carry on.
        const copy = e instanceof NetworkError ? recallReport(uid, Number(id)) : null;
        if (copy) { setReport(copy); setOfflineCopy(true); } else setError(e.message);
      });
    return () => { live = false; };
  }, [id, user?.id]);

  const guarded = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    setBusy(true);
    try {
      return await fn();
    } catch (e) {
      if (e instanceof ApiError && e.problems.length) setProblems(e.problems);
      toast.error(e instanceof Error ? e.message : "Something went wrong.");
      return null;
    } finally {
      setBusy(false);
    }
  }, [toast]);

  /** Background save: quiet, and tells the sheet whether the server was reachable. */
  const onAutosave = async (payload: SavePayload): Promise<AutosaveReply> => {
    if (!report) return { ok: false, message: "The sheet has not loaded." };
    try {
      const r = await api.save(report.id, payload);
      setReport(r.report);
      setOfflineCopy(false);
      rememberReport(user?.id ?? 0, r.report);
      return { ok: true, report: r.report };
    } catch (e) {
      if (e instanceof NetworkError) return { ok: false, offline: true };
      return { ok: false, message: e instanceof Error ? e.message : "Could not save." };
    }
  };

  const onPublish = async (): Promise<ReportDto | null> => {
    if (!report) return null;
    const r = await guarded(() => api.publish(report.id));
    if (!r) return null;
    setProblems([]);
    setReport(r.report);
    toast.ok("Submitted. The admin can now review it.");
    return r.report;
  };

  // Marking Done only flips one line's status, so it works on locked sheets too.
  const onSettle = isAdmin
    ? undefined
    : async (lineId: number, input: SettleInput): Promise<ExpenseLine | null> => {
        if (!report) return null;
        const r = await guarded(() => api.settle(report.id, lineId, input));
        if (!r) return null;
        // Sukli changes the expected Money Remit, so take the server's refreshed totals too.
        api.get(report.id).then((fresh) => setReport(fresh.report)).catch(() => {});
        toast.ok(input.done ? "Marked Done." : "Put back to Pending.");
        return r.line;
      };

  // Mark done on a sale with an estimate: the money came back; the server adds it to the totals.
  const onIncomeDone = isAdmin || !report || report.status === "APPROVED"
    ? undefined
    : async (lineId: number, amount: string, note: string): Promise<IncomeLine | null> => {
        const r = await guarded(() => api.incomeDone(report.id, lineId, { amount, note }));
        if (!r) return null;
        api.get(report.id).then((fresh) => setReport(fresh.report)).catch(() => {});
        toast.ok("Marked Done. The money now counts in the totals.");
        return r.line;
      };

  // Receipts on a sales line: only while the sheet is open to the encoder (the server checks this too).
  const onAttach = isAdmin || !(report && (report.status === "DRAFT" || report.status === "RETURNED"))
    ? undefined
    : async (lineId: number, files: File[]): Promise<IncomeLine | null> => {
        if (!report) return null;
        const r = await guarded(() => api.attachIncomeProofs(report.id, lineId, files));
        if (!r) return null;
        toast.ok(files.length > 1 ? "Receipts attached." : "Receipt attached.");
        return r.line;
      };

  // Withdrawals change the expected Money Remit, so reload the sheet after. Resolves to a message for the dialog, or null.
  const withdrawalCall = async (fn: () => Promise<unknown>, done: string): Promise<string | null> => {
    if (!report) return null;
    try {
      await fn();
      // It is recorded now: a failed refresh must not read as a failed withdrawal.
      await api.get(report.id).then((fresh) => setReport(fresh.report)).catch(() => toast.error("Recorded, but the new totals did not load. Reload the page."));
      toast.ok(done);
      return null;
    } catch (e) {
      if (e instanceof NetworkError) return `${e.message} Press the button again: it will not be recorded twice. If you close this first, reload the sheet and check before doing it again.`;
      return e instanceof Error ? e.message : "Something went wrong.";
    }
  };
  // An approved sheet is final except the latest one, where cash can still be withdrawn or deposited.
  const canWithdraw = !!report && (report.status !== "APPROVED" || report.canAdjust);
  const onWithdraw = canWithdraw ? (v: { amount: string; reason: string; passcode: string; expenseLineId?: number; source?: string; requestKey?: string }) => withdrawalCall(() => api.withdraw(report!.id, v), "Withdrawal recorded.") : undefined;
  // Only the admin adds a deposit: while the sheet waits for approval, or on the latest approved sheet.
  const onCashIn = isAdmin && (report?.status === "PUBLISHED" || report?.canAdjust) ? (v: { name: string; note: string; amount: string; passcode: string; requestKey?: string }) => withdrawalCall(() => api.addCashIn(report.id, v), "Deposit added.") : undefined;
  const onVoidWithdrawal = canWithdraw ? (id: number, v: { amount: string; reason: string; passcode: string }) => withdrawalCall(() => api.voidWithdrawal(report!.id, id, { reason: v.reason, passcode: v.passcode }), "Withdrawal cancelled.") : undefined;

  const review = async (fn: () => Promise<ReportDto>) => {
    const r = await guarded(fn);
    if (r) setReport(r);
  };

  if (error && !report) return <main className="page"><p className="form-error">{error}</p><Link to={base} className="back"><Icon name="back" />Back</Link></main>;
  if (!report) return <PageLoader label="Opening sheet" />;

  const editable = !isAdmin && (report.status === "DRAFT" || report.status === "RETURNED");

  return (
    <main className="page sheet-page">
      {offlineCopy && <div className="banner returned no-print" role="status">You are offline. This is the last copy saved on this device; what you type is kept here and saves by itself when the connection is back.</div>}
      {isAdmin && <ReviewBar report={report} busy={busy} run={review} />}
      {/* Remount only when the lifecycle changes, so typing is never interrupted by a save. */}
      <FinanceReport
        key={`${report.id}-${report.status}-${report.returnedAt ?? ""}`}
        report={report}
        readOnly={!editable}
        busy={busy}
        problems={problems}
        onAutosave={onAutosave}
        onPublish={onPublish}
        onSettle={onSettle}
        onAttach={onAttach}
        onIncomeDone={onIncomeDone}
        onWithdraw={onWithdraw}
        onCashIn={onCashIn}
        onVoidWithdrawal={onVoidWithdrawal}
        onHistory={() => setShowHistory(true)}
        back={<Link to={base} className="back"><Icon name="back" />Back to list</Link>}
      />
      {showHistory && <History id={report.id} version={`${report.status}-${report.updatedAt}`} onClose={() => setShowHistory(false)} />}
    </main>
  );
}
