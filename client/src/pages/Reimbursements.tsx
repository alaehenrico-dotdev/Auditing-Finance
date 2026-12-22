import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { ListSkeleton } from "../Loader";
import { Pager } from "../Pager";
import { usePagedList } from "../hooks/usePagedList";
import { PAYOUT_SOURCE_LABEL } from "../lib/labels";
import { formatPeso, toCents } from "../lib/money";
import { longDate } from "./ReportTable";
import "./reimbursements.css";

const when = (iso: string) => new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });
const peso = (v: string) => `₱ ${formatPeso(toCents(v))}`;

/** Every overspend the person was reimbursed for (or still is owed), with each payout, cancelled ones marked. Read only. */
export function Reimbursements() {
  const [status, setStatus] = useState<"all" | "open" | "paid">("all");
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  // Typing waits a moment before the list is asked again.
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(text.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [text]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const fetchPage = useCallback((offset: number, limit: number) => api.reimbursements(status, q, from, to, offset, limit), [status, q, from, to]);
  const list = usePagedList(fetchPage, 10);
  const lines = list.data?.lines ?? null;

  const FILTERS = [["all", "All"], ["open", "Still owed"], ["paid", "Paid back"]] as const;
  return (
    <main className="page">
      <section className="card reimb">
        <h2>Reimbursements <small>what was spent beyond what was given, and how it was paid back</small></h2>
        {lines !== null && lines.length > 0 && (
          <dl className="reimb-stats">
            <div><dt>Shown</dt><dd>{list.total}</dd></div>
            <div><dt>Paid back</dt><dd>{peso(list.data!.totalPaid)}</dd></div>
            <div className={toCents(list.data!.totalOwed) > 0 ? "owed" : ""}><dt>Still owed</dt><dd>{peso(list.data!.totalOwed)}</dd></div>
          </dl>
        )}
        <div className="reimb-filters">
          <div className="hist-filters" role="group" aria-label="Status">
            {FILTERS.map(([id, label]) => <button key={id} className={`hist-chip ${status === id ? "on" : ""}`} aria-pressed={status === id} onClick={() => setStatus(id)}>{label}</button>)}
          </div>
          <input className="hist-search" type="search" placeholder="Search by name" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search by name" />
          <label className="reimb-date"><span>From</span><input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="reimb-date"><span>To</span><input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
          {(from || to) && <button className="mini link" onClick={() => { setFrom(""); setTo(""); }}>Clear dates</button>}
        </div>
        {list.error && <p className="form-error" role="alert">{list.error}</p>}
        {lines === null ? <ListSkeleton rows={5} /> : lines.length === 0 ? (
          <p className="empty">Nothing here{from || to || q || status !== "all" ? " for these filters" : " yet. An expense appears when it is marked Done with more spent than given"}.</p>
        ) : (
          <>
            <ul className="reimb-list">
              {lines.map((l) => {
                const bal = toCents(l.balance);
                const live = l.payouts.filter((p) => !p.voided).length;
                const state = bal === 0 ? "paid" : live > 0 ? "partly" : "open";
                const label = state === "paid" ? "Paid" : state === "partly" ? "Partly paid" : "Open";
                return (
                  <li key={l.id} className={`reimb-item ${state}`}>
                    <div className="reimb-top">
                      <div className="reimb-who">
                        <strong>{l.name}</strong>
                        <Link to={`/reports/${l.reportId}`}>{longDate(l.reportDate)}</Link>
                      </div>
                      <span className={`reimb-badge ${state}`}>{label}</span>
                    </div>
                    <dl className="reimb-figs">
                      <div><dt>Owed</dt><dd>{peso(l.owed)}</dd></div>
                      <div><dt>Paid</dt><dd>{peso(l.paid)}</dd></div>
                      <div className="bal"><dt>Balance</dt><dd className={bal === 0 ? "" : "due-late-text"}>{peso(l.balance)}</dd></div>
                    </dl>
                    {l.payouts.length > 0 && (
                      <>
                        <button className="mini link" aria-expanded={!!open[l.id]} onClick={() => setOpen((m) => ({ ...m, [l.id]: !m[l.id] }))}>
                          {open[l.id] ? "Hide payouts" : `Payouts (${l.payouts.length})`}
                        </button>
                        {open[l.id] && (
                          <ul className="reimb-payouts">
                            {l.payouts.map((p) => (
                              <li key={p.id} className={p.voided ? "void" : ""}>
                                <span className="what">{when(p.at)} · {p.by}</span>
                                <span className="how">{PAYOUT_SOURCE_LABEL[p.source] ?? p.source}{p.reason ? ` · ${p.reason}` : ""}</span>
                                <span className="amt">{p.voided ? <s>{peso(p.amount)}</s> : peso(p.amount)}</span>
                                {p.voided && <span className="cancel">Cancelled{p.voidReason ? `: ${p.voidReason}` : ""}</span>}
                              </li>
                            ))}
                          </ul>
                        )}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
            <Pager page={list.page} pageSize={list.pageSize} total={list.total} loading={list.loading} onPage={list.goToPage} onPageSize={list.setPageSize} label="Reimbursements pages" />
          </>
        )}
      </section>
    </main>
  );
}
