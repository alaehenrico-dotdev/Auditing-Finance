import { Fragment, useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { ListSkeleton } from "../Loader";
import { Pager } from "../Pager";
import { usePagedList } from "../hooks/usePagedList";
import { PAYOUT_SOURCE_LABEL } from "../lib/labels";
import { formatPeso, toCents } from "../lib/money";
import { longDate } from "./ReportTable";

const when = (iso: string) => new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });
const peso = (v: string) => `₱ ${formatPeso(toCents(v))}`;

/** Every overspend the person was reimbursed for (or still is owed), with each payout, cancelled ones marked. Read only. */
export function Reimbursements() {
  const [status, setStatus] = useState<"all" | "open" | "paid">("all");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const fetchPage = useCallback((offset: number, limit: number) => api.reimbursements(status, q.trim(), from, to, offset, limit), [status, q, from, to]);
  const list = usePagedList(fetchPage, 10);
  const lines = list.data?.lines ?? null;

  return (
    <main className="page">
      <section className="card">
        <h2>Reimbursements <small>what was spent beyond what was given, and how it was paid back</small></h2>
        <div className="row-filters">
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Status">
            <option value="all">All</option><option value="open">Still owed</option><option value="paid">Paid back</option>
          </select>
          <input type="search" placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search by name" />
          <label>From <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>To <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
          {(from || to) && <button className="mini link" onClick={() => { setFrom(""); setTo(""); }}>Clear dates</button>}
        </div>
        {list.error && <p className="form-error" role="alert">{list.error}</p>}
        {lines === null ? <ListSkeleton rows={5} /> : lines.length === 0 ? (
          <p className="empty">Nothing here yet. An expense appears when it is marked Done with more spent than given.</p>
        ) : (
          <>
            <p className="pending-total"><strong>{list.total}</strong> shown · <strong>{peso(list.data!.totalPaid)}</strong> paid back · <strong className={toCents(list.data!.totalOwed) > 0 ? "due-late-text" : ""}>{peso(list.data!.totalOwed)}</strong> still owed</p>
            <div className="scroll">
              <table className="list">
                <thead><tr><th>Name</th><th>Sheet</th><th className="num">Owed</th><th className="num">Paid</th><th className="num">Balance</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {lines.map((l) => {
                    const bal = toCents(l.balance);
                    const live = l.payouts.filter((p) => !p.voided).length;
                    const label = bal === 0 ? "Paid" : live > 0 ? "Partly paid" : "Open";
                    return (
                      <Fragment key={l.id}>
                        <tr>
                          <td><strong>{l.name}</strong></td>
                          <td><Link to={`/reports/${l.reportId}`}>{longDate(l.reportDate)}</Link></td>
                          <td className="num">{peso(l.owed)}</td>
                          <td className="num">{peso(l.paid)}</td>
                          <td className="num"><strong className={bal === 0 ? "" : "due-late-text"}>{peso(l.balance)}</strong></td>
                          <td>{label}</td>
                          <td className="num act">{l.payouts.length > 0 && <button className="mini link" aria-expanded={!!open[l.id]} onClick={() => setOpen((m) => ({ ...m, [l.id]: !m[l.id] }))}>{open[l.id] ? "Hide" : "Payouts"}</button>}</td>
                        </tr>
                        {open[l.id] && l.payouts.map((p) => (
                          <tr key={`p${p.id}`} className="muted small">
                            <td colSpan={2}>{when(p.at)} · {p.by}</td>
                            <td colSpan={2}>{PAYOUT_SOURCE_LABEL[p.source] ?? p.source}{p.reason ? ` · ${p.reason}` : ""}</td>
                            <td className="num">{p.voided ? <s>{peso(p.amount)}</s> : peso(p.amount)}</td>
                            <td colSpan={2}>{p.voided ? `Cancelled${p.voidReason ? `: ${p.voidReason}` : ""}` : ""}</td>
                          </tr>
                        ))}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pager page={list.page} pageSize={list.pageSize} total={list.total} loading={list.loading} onPage={list.goToPage} onPageSize={list.setPageSize} label="Reimbursements pages" />
          </>
        )}
      </section>
    </main>
  );
}
