import { Fragment, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { ListSkeleton } from "../Loader";
import { formatPeso, toCents } from "../lib/money";
import type { FlowReport, FlowRow } from "../types";
import { longDate } from "./ReportTable";

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const peso = (v: string | null) => (v === null ? "" : `₱ ${formatPeso(toCents(v))}`);
const ago = (days: number) => { const d = new Date(); d.setDate(d.getDate() - days); return iso(d); };
const PRESETS = [
  { label: "Last 30 days", range: () => [ago(29), iso(new Date())] },
  { label: "This month", range: () => { const n = new Date(); return [iso(new Date(n.getFullYear(), n.getMonth(), 1)), iso(n)]; } },
  { label: "Last month", range: () => { const n = new Date(); return [iso(new Date(n.getFullYear(), n.getMonth() - 1, 1)), iso(new Date(n.getFullYear(), n.getMonth(), 0))]; } },
] as const;

const stamp = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" }) : "");

/** The full picture of one day: who prepared and approved it, every deposit and withdrawal, and what is still pending. */
function DayDetail({ r }: { r: FlowRow }) {
  return (
    <div className="flow-detail">
      <p><b>Prepared by</b> {r.preparedBy}{r.publishedAt ? ` · submitted ${stamp(r.publishedAt)}` : ""} · <b>Approved by</b> {r.approvedBy ? `${r.approvedBy} · ${stamp(r.approvedAt)}` : "not yet"}</p>
      <p><b>Total benta</b> {peso(r.totalBenta)} (non-cash {peso(r.nonCashBenta)}) · <b>Pending expenses</b> {r.pending.count} ({peso(r.pending.amount)})</p>
      <p><b>Deposits</b> {r.deposits.length === 0 ? "none" : ""}</p>
      {r.deposits.length > 0 && <ul>{r.deposits.map((d, i) => <li key={i}>{peso(d.amount)} · {d.source || "Deposit"} · {d.by ?? "unknown"}{d.at ? ` · ${stamp(d.at)}` : ""}</li>)}</ul>}
      <p><b>Withdrawals</b> {r.withdrawals.length === 0 ? "none" : ""}</p>
      {r.withdrawals.length > 0 && <ul>{r.withdrawals.map((w, i) => <li key={i} className={w.voidedAt ? "flow-void" : ""}>{peso(w.amount)} · {w.reason} · {w.by} · {stamp(w.at)}{w.voidedAt ? ` · voided ${stamp(w.voidedAt)}${w.voidReason ? `: ${w.voidReason}` : ""}` : ""}</li>)}</ul>}
    </div>
  );
}

/** Admin-only, for the manager: the cash through every sheet of a period, day by day, with the checks that it carries over and adds up. */
export function Monitoring() {
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const toggle = (id: number) => setOpen((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const [[from, to], setRange] = useState<readonly string[]>(() => PRESETS[0].range());
  const [data, setData] = useState<FlowReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    setData(null);
    setError("");
    api.flow(from!, to!).then((r) => live && setData(r)).catch((e) => live && setError(e instanceof Error ? e.message : "Could not load the cash flow."));
    return () => { live = false; };
  }, [from, to]);

  const clean = data && data.issues.length === 0;
  return (
    <main className="page">
      <section className="card audit">
        <h2>Monitoring</h2>
        <p className="muted small">Every submitted and approved sheet in the period, in date order: starting cash, what came in and went out, the expected Money Remit and the cash received. The checks confirm each day starts with the cash the previous approved day closed with and that every Money Remit adds up.</p>
        <div className="export-form">
          {PRESETS.map((p) => <button key={p.label} className="ghost dark" onClick={() => setRange(p.range())}>{p.label}</button>)}
          <label>From<input type="date" value={from} max={to} onChange={(e) => e.target.value && setRange([e.target.value, to!])} /></label>
          <label>To<input type="date" value={to} min={from} onChange={(e) => e.target.value && setRange([from!, e.target.value])} /></label>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {!data && !error && <ListSkeleton />}
        {data && (
          <>
            <p className={`flow-verdict ${clean ? "ok" : "warn"}`} role="status">
              {data.rows.length === 0 ? "No submitted or approved sheets in this period." : clean ? "All checks pass: the cash carries over day to day, every Money Remit adds up and there is no variance." : `${data.issues.length} finding${data.issues.length > 1 ? "s" : ""} to look at.`}
            </p>
            {data.issues.length > 0 && (
              <ul className="flow-issues">{data.issues.map((i, n) => <li key={n}><Link to={`/admin/reports/${i.id}`}>{longDate(i.date)}</Link> {i.text}</li>)}</ul>
            )}
            {data.missing.length > 0 && (
              <div className="flow-exceptions">
                <h3>No sheet submitted <small>{data.missing.length} day{data.missing.length > 1 ? "s" : ""} in this period</small></h3>
                <ul>{data.missing.map((d) => <li key={d}>{longDate(d)}</li>)}</ul>
              </div>
            )}
            {data.exceptions.length > 0 && (
              <div className="flow-exceptions">
                <h3>To review <small>{data.exceptions.length} item{data.exceptions.length > 1 ? "s" : ""} from the audit trail</small></h3>
                <ul>{data.exceptions.map((x, n) => <li key={n}><Link to={`/admin/reports/${x.id}`}>{longDate(x.date)}</Link> {x.text} <small>{stamp(x.at)}</small></li>)}</ul>
              </div>
            )}
            {data.rows.length > 0 && (
              <div className="scroll">
                <table className="list flow-table">
                  <thead><tr><th className="ctr" aria-label="Details" /><th>Date</th><th>Status</th><th className="num">Starting</th><th className="num">Cash benta</th><th className="num">Deposits</th><th className="num">Gastos</th><th className="num">Sukli</th><th className="num">Withdrawn</th><th className="num">Expected</th><th className="num">Received</th><th className="num">Variance</th></tr></thead>
                  <tbody>
                    {data.rows.map((r) => (
                      <Fragment key={r.id}>
                      <tr>
                        <td className="ctr"><button className="mini ghost dark" aria-expanded={open.has(r.id)} aria-label={`Details for ${longDate(r.date)}`} onClick={() => toggle(r.id)}>{open.has(r.id) ? "−" : "+"}</button></td>
                        <td><Link to={`/admin/reports/${r.id}`}>{longDate(r.date)}</Link></td>
                        <td><span className={`chip ${r.status === "APPROVED" ? "approved" : "published"}`}>{r.status === "APPROVED" ? "Approved" : "Submitted"}</span></td>
                        <td className={`num ${r.carryGap && toCents(r.carryGap) !== 0 ? "flow-bad" : ""}`} title={r.carryGap && toCents(r.carryGap) !== 0 ? `Differs by ${peso(r.carryGap)} from the previous closing cash` : undefined}>{peso(r.starting)}</td>
                        <td className="num">{peso(r.cashBenta)}</td><td className="num">{peso(r.cashIn)}</td><td className="num">{peso(r.gastos)}</td><td className="num">{peso(r.sukli)}</td><td className="num">{peso(r.withdrawn)}</td>
                        <td className="num"><strong>{peso(r.expected)}</strong></td>
                        <td className="num">{peso(r.received) || "Not yet"}</td>
                        <td className={`num ${r.variance && toCents(r.variance) !== 0 ? "flow-bad" : ""}`}>{r.variance === null ? "" : peso(r.variance)}</td>
                      </tr>
                      {open.has(r.id) && <tr className="flow-detail-row"><td colSpan={12}><DayDetail r={r} /></td></tr>}
                      </Fragment>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr><td colSpan={3}>Period total</td><td className="num">{peso(data.opening)}</td><td className="num">{peso(data.totals.cashBenta)}</td><td className="num">{peso(data.totals.cashIn)}</td><td className="num">{peso(data.totals.gastos)}</td><td className="num">{peso(data.totals.sukli)}</td><td className="num">{peso(data.totals.withdrawn)}</td><td className="num" colSpan={2}>Closing {peso(data.closing) || "-"}</td><td className="num">{peso(data.totals.variance)}</td></tr>
                  </tfoot>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </main>
  );
}
