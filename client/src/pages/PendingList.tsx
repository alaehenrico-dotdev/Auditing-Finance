import { useCallback, useState } from "react";
import { Icon } from "../Icon";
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
  const done = async (l: PendingExpense, returned: string, note: string, slip: string) => {
    setSettling(null);
    setBusyId(l.id);
    setError("");
    try {
      await api.settle(l.reportId, l.id, { done: true, returned, note, slip });
      clearSettleDraft(l.id);
      list.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not mark it done.");
    } finally {
      setBusyId(null);
    }
  };

  const stillOut = toCents(list.data?.totalAmount ?? "0");

  return (
    <section className="card">
      <h2>Pending expenses <small>waiting for the person to remit</small></h2>
      {(error || list.error) && <p className="form-error" role="alert">{error || list.error}</p>}
      {settling && <SettleDialog name={settling.name} amount={settling.amount} reportId={settling.reportId} lineId={settling.id} onCancel={() => setSettling(null)} defaultSlip={settling.receiptNo} onConfirm={(r, n, s) => done(settling, r, n, s)} />}
      {lines === null ? (
        <p className="empty">Loading…</p>
      ) : lines.length === 0 ? (
        <p className="empty">Nothing pending. Everyone has remitted.</p>
      ) : (
        <>
          <p className="pending-total"><strong>{list.total}</strong> pending · <strong>₱ {formatPeso(stillOut)}</strong> still out{(list.data?.overdue ?? 0) > 0 && <> · <strong className="due-late-text">{list.data!.overdue} overdue</strong></>} <small className="muted">(liquidate within {LIQUIDATION_DAYS} days)</small></p>
          <div className="scroll">
            <table className="list">
              <thead>
                <tr><th>Name</th><th>Category</th><th>Given on</th><th>Deadline</th><th className="num">Amount</th><th /></tr>
              </thead>
              <tbody>
                {lines.map((l) => {
                  return (
                    <tr key={l.id}>
                      <td><strong>{l.name}</strong></td>
                      <td>{CATEGORY_LABEL[l.category] ?? l.category}</td>
                      <td>
                        <Link to={`${base}/${l.reportId}`}>{longDate(l.date)}</Link>
                      </td>
                      <td><DueBadge date={l.date} /></td>
                      <td className="num">₱ {formatPeso(toCents(l.amount))}</td>
                      <td className="num">
                        {canSettle && <button className="mini" disabled={busyId === l.id} onClick={() => setSettling(l)}><Icon name="check" />Mark done</button>}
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
