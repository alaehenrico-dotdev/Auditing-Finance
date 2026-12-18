import { useCallback, useState } from "react";
import { SettleDialog } from "../SettleDialog";
import { Link } from "react-router-dom";
import { api } from "../api";
import { formatPeso, toCents } from "../lib/money";
import type { PendingExpense } from "../types";
import { usePagedList } from "../hooks/usePagedList";
import { Pager } from "../Pager";
import { longDate } from "./ReportTable";
import { DueBadge } from "../DueBadge";
import { clearSettleDraft } from "../lib/settleDraft";
import { LIQUIDATION_DAYS } from "../lib/overdue";
import { ListSkeleton } from "../Loader";

const dayMonth = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-PH", { month: "short", day: "numeric" });
const updatedAt = (iso: string) => new Date(iso).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const CATEGORY_LABEL: Record<string, string> = { GAS: "Gas", SUPPLIES: "Supplies", FARE: "Fare", FOOD: "Food", ALLOWANCE: "Allowance", OTHER: "Other" };

/**
 * Every expense still waiting for the person to remit, across all days, oldest first.
 * `canSettle` (encoder) adds the Mark done button; the admin only watches the list.
 */
export function PendingList({ base, canSettle }: { base: string; canSettle: boolean }) {
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);

  const fetchPage = useCallback((offset: number, limit: number) => api.pending(offset, limit), []);
  const list = usePagedList(fetchPage, 10);
  const lines = list.data?.lines ?? null;

  const [settling, setSettling] = useState<PendingExpense | null>(null);
  const done = async (l: PendingExpense, returned: string, note: string, slip: string, remarks: string, overspent: string) => {
    setSettling(null);
    setBusyId(l.id);
    setError("");
    try {
      await api.settle(l.reportId, l.id, { done: true, returned, overspent, note, slip, remarks });
      clearSettleDraft(l.id);
      list.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not mark it done.");
    } finally {
      setBusyId(null);
    }
  };

  const saveProgress = async (l: PendingExpense, spent: string, note: string, remarks: string) => {
    setSettling(null);
    setError("");
    try {
      await api.liquidated(l.reportId, l.id, spent, note, remarks);
      list.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the liquidation.");
    }
  };

  const stillOut = toCents(list.data?.totalAmount ?? "0");

  return (
    <section className="card">
      <h2>Pending expenses <small>waiting for the person to remit</small></h2>
      {(error || list.error) && <p className="form-error" role="alert">{error || list.error}</p>}
      {settling && <SettleDialog name={settling.name} amount={settling.amount} reportId={settling.reportId} lineId={settling.id} onCancel={() => setSettling(null)} defaultSlip={settling.receiptNo} onConfirm={(r, n, s, rm, o) => done(settling, r, n, s, rm, o)} savedNote={settling.note} savedRemarks={settling.remarks} onSaveProgress={(spent, note, remarks) => saveProgress(settling, spent, note, remarks)} />}
      {lines === null ? (
        <ListSkeleton rows={5} />
      ) : lines.length === 0 ? (
        <p className="empty">Nothing pending. Everyone has remitted.</p>
      ) : (
        <>
          <p className="pending-total"><strong>{list.total}</strong> pending · <strong>₱ {formatPeso(stillOut)}</strong> still out{(list.data?.overdue ?? 0) > 0 && <> · <strong className="due-late-text">{list.data!.overdue} overdue</strong></>} <small className="muted">(liquidate within {LIQUIDATION_DAYS} days)</small></p>
          <div className="scroll">
            <table className="list pending-table">
              <thead>
                <tr><th>Name</th><th>Category</th><th>Given on</th><th>Deadline</th><th className="num">Amount</th><th className="num">Liquidated</th><th className="num" title="Returned excess">Returned</th><th className="num">Balance</th><th className="num">Receipts</th><th>Last updated</th><th className="act" /></tr>
              </thead>
              <tbody>
                {lines.map((l) => {
                  return (
                    <tr key={l.id}>
                      <td className="pname" title={[l.name, l.receiptNo && `Slip ${l.receiptNo}`, l.note, l.remarks && `Remarks: ${l.remarks}`].filter(Boolean).join(" · ")}>
                        <strong>{l.name}</strong>
                        {l.receiptNo && <small className="muted"> · Slip {l.receiptNo}</small>}
                        {(l.note || l.remarks) && <small className="muted"> · {[l.note, l.remarks && `Remarks: ${l.remarks}`].filter(Boolean).join(" · ")}</small>}
                      </td>
                      <td>{CATEGORY_LABEL[l.category] ?? l.category}</td>
                      <td title={longDate(l.date)}>
                        <Link to={`${base}/${l.reportId}`}>{dayMonth(l.date)}</Link>
                        <small className="muted"> · #{l.sheetNo}</small>
                      </td>
                      <td><DueBadge date={l.date} /></td>
                      <td className="num">₱ {formatPeso(toCents(l.amount))}</td>
                      <td className="num">₱ {formatPeso(toCents(l.liquidated))}</td>
                      <td className="num">₱ {formatPeso(toCents(l.returnedExcess))}</td>
                      <td className="num"><strong className={toCents(l.balance) === 0 ? "" : "due-late-text"}>₱ {formatPeso(toCents(l.balance))}</strong></td>
                      <td className="num">{l.receipts === 0 ? "-" : l.receipts}</td>
                      <td>{l.progressAt ? <span title={`By ${l.progressBy}`}>{updatedAt(l.progressAt)}</span> : <span className="muted">Not started</span>}</td>
                      <td className="num act">
                        {canSettle && <button className="mark-btn" disabled={busyId === l.id} onClick={() => setSettling(l)}>Mark done</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pager page={list.page} pageSize={list.pageSize} total={list.total} loading={list.loading} onPage={list.goToPage} onPageSize={list.setPageSize} label="Pending expenses pages" />
        </>
      )}
    </section>
  );
}
