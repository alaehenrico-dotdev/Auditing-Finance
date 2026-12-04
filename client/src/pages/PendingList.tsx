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

const CATEGORY_LABEL: Record<string, string> = { GAS: "Gas", SUPPLIES: "Supplies", FARE: "Fare", FOOD: "Food", ALLOWANCE: "Allowance", OTHER: "Other" };

const daysAgo = (iso: string) => {
  const d = new Date(iso + "T00:00:00");
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((now.getTime() - d.getTime()) / 86_400_000));
};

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
  const done = async (l: PendingExpense, returned: string, note: string, slip: string, files: File[]) => {
    setSettling(null);
    setBusyId(l.id);
    setError("");
    try {
      await api.settle(l.reportId, l.id, { done: true, returned, note, slip, files });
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
      {settling && <SettleDialog name={settling.name} amount={settling.amount} onCancel={() => setSettling(null)} defaultSlip={settling.receiptNo} onConfirm={(r, n, s, f) => done(settling, r, n, s, f)} />}
      {lines === null ? (
        <p className="empty">Loading…</p>
      ) : lines.length === 0 ? (
        <p className="empty">Nothing pending. Everyone has remitted.</p>
      ) : (
        <>
          <p className="pending-total"><strong>{list.total}</strong> pending · <strong>₱ {formatPeso(stillOut)}</strong> still out</p>
          <div className="scroll">
            <table className="list">
              <thead>
                <tr><th>Name</th><th>Category</th><th>Given on</th><th className="num">Amount</th><th /></tr>
              </thead>
              <tbody>
                {lines.map((l) => {
                  const age = daysAgo(l.reportDate);
                  return (
                    <tr key={l.id}>
                      <td><strong>{l.name}</strong></td>
                      <td>{CATEGORY_LABEL[l.category] ?? l.category}</td>
                      <td>
                        <Link to={`${base}/${l.reportId}`}>{longDate(l.reportDate)}</Link>
                        {age > 0 && <small className={`waiting ${age >= 3 ? "overdue" : ""}`}> · waiting {age} day{age === 1 ? "" : "s"}</small>}
                      </td>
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
