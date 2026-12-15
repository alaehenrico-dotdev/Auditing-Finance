import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Icon, type IconName } from "../Icon";
import { cachedDashboard, loadDashboard } from "../lib/dashboardCache";
import { stampFull } from "../lib/stamp";
import { ACTION_LABEL } from "../lib/auditLabels";
import { shortDate } from "../lib/dates";
import { CATEGORY_LABEL, PAYMENT_LABEL } from "../lib/labels";
import { formatPeso, toCents } from "../lib/money";
import type { DashboardData } from "../types";
import "../dashboard.css";
import { DashSkeleton } from "../Loader";

const RANGES = [{ days: 7, label: "7 days" }, { days: 30, label: "30 days" }, { days: 90, label: "90 days" }, { days: 365, label: "1 year" }];
const peso = (v: string) => `₱ ${formatPeso(toCents(v))}`;
const signed = (v: string) => (toCents(v) > 0 ? `+ ${peso(v)}` : toCents(v) < 0 ? `- ${peso(v.replace("-", ""))}` : peso(v));
const when = stampFull;

function Tile({ label, value, sub, tone, icon }: { label: string; value: string; sub?: string; tone?: "bad" | "good"; icon: IconName }) {
  return (
    <div className={`dash-tile ${tone ?? ""}`}>
      <span className="dash-ico" aria-hidden="true"><Icon name={icon} size={76} /></span>
      <span className="muted small">{label}</span>
      <strong>{value}</strong>
      {sub && <span className="muted small">{sub}</span>}
    </div>
  );
}

function BarList({ rows, empty }: { rows: { name: string; note: string; amount: string }[]; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => toCents(r.amount)));
  if (rows.length === 0) return <p className="muted small">{empty}</p>;
  return (
    <ul className="dash-bars">
      {rows.map((r) => (
        <li key={r.name}>
          <span className="dash-bar-top"><span>{r.name} <small className="muted">{r.note}</small></span><b>{peso(r.amount)}</b></span>
          <span className="dash-bar"><i style={{ width: `${Math.max(2, (toCents(r.amount) / max) * 100)}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}

/** Round the top of the axis up to a tidy number (1, 2, 2.5, 5 x 10^n) so the grid lines read cleanly. */
function niceMax(cents: number): number {
  const mag = 10 ** Math.floor(Math.log10(Math.max(cents, 1)));
  return ([1, 2, 2.5, 5, 10].find((m) => m * mag >= cents) ?? 10) * mag;
}
const compact = (cents: number) => {
  const v = cents / 100;
  return v >= 1_000_000 ? `${+(v / 1_000_000).toFixed(1)}M` : v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : String(Math.round(v));
};
const netText = (cents: number) => (cents === 0 ? "0" : `${cents > 0 ? "+" : "-"}${compact(Math.abs(cents))}`);

function Trend({ daily, money }: { daily: DashboardData["daily"]; money: DashboardData["money"] }) {
  if (daily.length === 0) return <p className="muted small">No submitted sheets in this range.</p>;
  const rows = daily.map((d) => ({ ...d, s: toCents(d.benta), g: toCents(d.gastos) }));
  const top = niceMax(Math.max(...rows.flatMap((r) => [r.s, r.g])));
  const ticks = [1, 0.75, 0.5, 0.25, 0].map((f) => top * f);
  const labelled = rows.length <= 14;
  return (
    <div className="dash-chart">
      <p className="dash-chart-sum">
        <span>Sales <b>{peso(money.totalBenta)}</b></span>
        <span>Expenses <b>{peso(money.totalGastos)}</b></span>
        <span className={toCents(money.net) < 0 ? "neg" : "pos"}>Net <b>{signed(money.net)}</b></span>
      </p>
      <div className="dash-chart-body" role="img" aria-label="Sales and expenses per day">
        <div className="dash-axis" aria-hidden="true">{ticks.map((v) => <span key={v}>{compact(v)}</span>)}</div>
        <div className="dash-plot">
          <div className="dash-rows" aria-hidden="true">{ticks.map((v) => <i key={v} />)}</div>
          <div className="dash-cols">
            {rows.map((r) => (
              <Link key={r.id} to={`/admin/reports/${r.id}`} className={`dash-col ${r.status === "PUBLISHED" ? "waiting" : ""}`}>
                <i className="sales" style={{ height: `${(r.s / top) * 100}%` }} />
                <i className="spend" style={{ height: `${(r.g / top) * 100}%` }} />
                <span className="dash-tip">
                  <b>{shortDate(r.date)}</b>
                  <span>Sales {peso(r.benta)}</span><span>Expenses {peso(r.gastos)}</span>
                  <span>Net {signed(r.net)}</span><span>Money Remit {peso(r.remit)}</span>
                  <em>{r.status === "APPROVED" ? "Approved" : "Waiting for approval"}</em>
                </span>
              </Link>
            ))}
          </div>
          <div className="dash-xlabels">
            {rows.map((r) => (
              <span key={r.id}>
                {labelled ? shortDate(r.date).replace(/, \d{4}$/, "") : new Date(r.date + "T00:00:00").getDate()}
                {labelled && <small className={toCents(r.net) < 0 ? "neg" : "pos"}>{netText(toCents(r.net))}</small>}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Checks({ d }: { d: DashboardData }) {
  const items = [
    { ok: d.sheets.waiting === 0, text: `${d.sheets.waiting} sheet(s) waiting for approval`, hint: d.sheets.oldestWaiting ? `oldest: ${shortDate(d.sheets.oldestWaiting)}` : "" },
    { ok: d.sheets.returned === 0, text: `${d.sheets.returned} sheet(s) returned to the encoder`, hint: "" },
    { ok: d.cashAdvances.overdue === 0, text: `${d.cashAdvances.overdue} cash advance(s) past the liquidation deadline`, hint: "" },
    { ok: d.checks.varianceSheets === 0, text: `${d.checks.varianceSheets} approved sheet(s) where cash received differs from expected`, hint: "" },
    { ok: d.checks.doneWithoutReceipt === 0, text: `${d.checks.doneWithoutReceipt} Done expense(s) without a receipt`, hint: "" },
    { ok: d.checks.nonCashSalesWithoutProof === 0, text: `${d.checks.nonCashSalesWithoutProof} non-cash sale(s) without proof of payment`, hint: `${d.checks.nonCashShare}% of sales are non-cash` },
  ];
  return (
    <ul className="dash-checks">
      {items.map((i) => <li key={i.text} className={i.ok ? "ok" : "warn"}><span aria-hidden="true">{i.ok ? "✓" : "!"}</span><span>{i.text}{i.hint && <small className="muted"> · {i.hint}</small>}</span></li>)}
    </ul>
  );
}

function Advances({ a }: { a: DashboardData["cashAdvances"] }) {
  return (
    <>
      <div className="dash-split" role="img" aria-label="Cash advances: spent, returned, still out">
        <i className="spent" style={{ width: `${a.share.spent}%` }} />
        <i className="back" style={{ width: `${a.share.returned}%` }} />
        <i className="out" style={{ width: `${a.share.out}%` }} />
      </div>
      <p className="dash-legend"><span className="spent">Spent {peso(a.liquidated)}</span><span className="back">Returned {peso(a.returnedExcess)}</span><span className="out">Still out {peso(a.outstanding)}</span></p>
      {a.people.length === 0 ? <p className="muted small">Nothing is waiting to be liquidated.</p> : (
        <ul className="dash-rowcards">
          {a.people.map((p) => (
            <li key={p.name}>
              <span className="dash-rc-main"><span className="dash-rc-title"><b>{p.name}</b>{p.overdue > 0 && <span className="dash-late">{p.overdue} overdue</span>}</span><small className="muted">{p.count} open · given {peso(p.given)}</small></span>
              <span className="dash-rc-amt">{peso(p.outstanding)}<small className="muted">still out</small></span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function AdminDashboard() {
  const [days, setDays] = useState(30);
  const [d, setD] = useState<DashboardData | null>(() => cachedDashboard(30));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setError("");
    setBusy(true);
    const known = cachedDashboard(days);
    if (known) setD(known);
    loadDashboard(days).then((r) => live && setD(r)).catch((e) => live && setError(e instanceof Error ? e.message : "Could not load the dashboard.")).finally(() => live && setBusy(false));
    // The manager keeps this page open: the numbers and the activity feed refresh quietly while it is showing.
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") loadDashboard(days).then((r) => live && setD(r)).catch(() => undefined);
    }, 15000);
    return () => { live = false; window.clearInterval(timer); };
  }, [days]);

  return (
    <main className="page"><section className="dash" aria-label="Dashboard">
      <div className="dash-head">
        <h2>Dashboard <small className="muted">{d ? `${shortDate(d.range.from)} to ${shortDate(d.range.to)} · submitted sheets only` : ""}</small></h2>
        <div className="dash-range" role="group" aria-label="Date range" style={{ ["--i" as string]: Math.max(0, RANGES.findIndex((r) => r.days === days)) }}>
          <span className="dash-range-pill" aria-hidden="true" />
          {RANGES.map((r) => <button key={r.days} className={days === r.days ? "on" : ""} aria-pressed={days === r.days} onClick={() => setDays(r.days)}>{r.label}</button>)}
        </div>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!d ? error ? null : <DashSkeleton /> : (
        <div key={`${d.range.days}-${d.range.to}`} className={`dash-body ${busy ? "is-busy" : ""}`}>
          <div className="dash-tiles">
            <Tile icon="trend" label="Total Benta (sales)" value={peso(d.money.totalBenta)} sub={`Cash ${peso(d.money.cashBenta)} · not cash ${peso(d.money.nonCashBenta)}`} />
            <Tile icon="receipt" label="Total Gastos (expenses)" value={peso(d.money.totalGastos)} sub={`Sukli returned ${peso(d.money.sukli)}`} />
            <Tile icon="cashin" label="Deposit (not sales)" value={peso(d.money.cashIn)} />
            <Tile icon="wallet" label="Expected vs received" value={peso(d.money.receivedRemit)} sub={`Expected ${peso(d.money.expectedRemit)}`} />
            <Tile icon="scale" label="Over / short" value={signed(d.money.variance)} tone={toCents(d.money.variance) === 0 ? "good" : "bad"} sub="approved sheets only" />
          </div>

          <div className="dash-grid">
            <section className="card"><h3>Needs attention</h3><Checks d={d} />
              {d.waiting.length > 0 && <ul className="dash-list">{d.waiting.map((w) => <li key={w.id}><Link to={`/admin/reports/${w.id}`}>{shortDate(w.date)}</Link><span className="muted small">by {w.by}{w.publishedAt ? ` · ${when(w.publishedAt)}` : ""}</span><b>{peso(w.remit)}</b></li>)}</ul>}
            </section>
            <section className="card dash-trend-card"><h3>Sales and expenses per day <small className="muted"><i className="key sales" />Sales <i className="key spend" />Expenses <i className="key waiting" />Striped = waiting for approval</small></h3><Trend daily={d.daily} money={d.money} /></section>
            <section className="card"><h3>Cash advances still out <small className="muted">{d.cashAdvances.open} open · given {peso(d.cashAdvances.given)}</small></h3><Advances a={d.cashAdvances} /></section>
            <section className="card"><h3>Where the money went</h3>
              <BarList empty="No expenses in this range." rows={d.expensesByCategory.map((r) => ({ name: CATEGORY_LABEL[r.category], note: `${r.count}`, amount: r.amount }))} />
            </section>
            <section className="card"><h3>How sales were paid</h3>
              <BarList empty="No sales in this range." rows={d.salesByPayment.map((r) => ({ name: PAYMENT_LABEL[r.type], note: `${r.count}`, amount: r.amount }))} />
              <h3 className="dash-sub">Top routes</h3>
              <BarList empty="No sales in this range." rows={d.salesByRoute.map((r) => ({ name: r.name, note: `${r.count}`, amount: r.amount }))} />
            </section>
            <section className="card"><h3>Cash received differs from expected</h3>
              {d.variances.length === 0 ? <p className="muted small">Every approved sheet matched.</p> : (
                <ul className="dash-rowcards">
                  {d.variances.map((v) => (
                    <li key={v.id}>
                      <span className="dash-rc-main"><Link to={`/admin/reports/${v.id}`}><b>{shortDate(v.date)}</b></Link><small className="muted">expected {peso(v.expected)} · received {peso(v.received)}</small></span>
                      <span className={`dash-rc-amt ${toCents(v.variance) < 0 ? "neg" : ""}`}>{signed(v.variance)}<small className="muted">over / short</small></span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="muted small dash-slips">Cash advance slips: {d.slips.used} used · {d.slips.open} unused · {d.slips.total} printed</p>
            </section>
            <section className="card dash-wide"><h3>Recent activity <small className="muted">latest 15 changes, everyone</small></h3>
              <ul className="dash-activity">{d.activity.map((e) => <li key={e.id}><span className="muted small">{when(e.at)}</span><span><b>{e.by}</b> · {ACTION_LABEL[e.action] ?? e.action}</span>{e.reportId && e.reportDate ? <Link to={`/admin/reports/${e.reportId}`}>{shortDate(e.reportDate)}</Link> : <span />}</li>)}</ul>
            </section>
          </div>
        </div>
      )}
    </section></main>
  );
}
