import { useEffect, useRef } from "react";
import { formatPeso, toCents, type SheetTotals } from "./lib/money";
import { CATEGORY_LABEL, PAYMENT_LABEL } from "./lib/labels";
import { liquidationOf } from "./lib/liquidation";
import type { ExpenseLine, IncomeLine, ReportDto } from "./types";
import "./print-sheet.css";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const peso = (c: number) => `₱ ${formatPeso(c)}`;
const cell = (a: string) => (toCents(a) === 0 ? "-" : formatPeso(toCents(a)));
const short = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
const used = (l: { name: string; amount: string }) => l.name.trim() !== "" || toCents(l.amount) !== 0;

interface Props {
  report: ReportDto;
  branch: string;
  timeStart: string;
  timeEnd: string;
  otApproved: boolean;
  otBy: string;
  expenses: ExpenseLine[];
  incomes: IncomeLine[];
  totals: SheetTotals;
  remarks: string;
  /** True when some expense is already Done (Mark done is parked otherwise): then sukli and Pending are printed too. */
  showStatus: boolean;
  pendingCents: number;
}

/**
 * The A4 print / PDF copy of the sheet: Pumasok, Nagastos and the Cash summary. Hidden on screen; when printing it is the
 * only thing on the page, whichever layout the person is using. Built from the same figures as the screen, never from the
 * form fields, so it always matches what is saved.
 */
export function PrintSheet(p: Props) {
  const { report: r, totals: t } = p;
  const day = DAYS[new Date(r.reportDate + "T00:00:00").getDay()];
  const date = new Date(r.reportDate + "T00:00:00").toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" });
  // The print time is stamped when the print dialog opens (button or Ctrl+P), not when the page was loaded.
  const stamp = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const set = () => { if (stamp.current) stamp.current.textContent = new Date().toLocaleString("en-PH"); };
    set();
    window.addEventListener("beforeprint", set);
    return () => window.removeEventListener("beforeprint", set);
  }, []);
  const exps = p.expenses.filter(used);
  const done = p.expenses.filter((l) => l.status === "DONE");
  const incs = p.incomes.filter(used);

  return (
    <section className="print-sheet" aria-hidden="true">
      <header className="ps-head">
        <img src="/alaeh-logo.png" alt="" />
        <div className="ps-title"><small>Ala Eh Product Ventures</small><h1>FINANCE REPORT</h1></div>
        <dl className="ps-meta">
          <div><dt>Date</dt><dd>{date} ({day})</dd></div>
          <div><dt>Sheet #</dt><dd>{r.no}</dd></div>
          {p.branch && <div><dt>Branch / Shift</dt><dd>{p.branch}</dd></div>}
          {(p.timeStart || p.timeEnd) && <div><dt>Time</dt><dd>{p.timeStart || "--"} to {p.timeEnd || "--"}{p.otApproved ? ` (OT approved${p.otBy ? ` by ${p.otBy}` : ""})` : ""}</dd></div>}
        </dl>
      </header>

      <section className="ps-section">
        <h2>Pumasok na Pera <small>sales / money in</small></h2>
        <table className="ps-table">
          <colgroup><col className="n" /><col className="dt" /><col /><col /><col /><col className="pay" /><col className="ref" /><col className="amt" /></colgroup>
          <thead><tr><th className="n">#</th><th>Date</th><th>Name</th><th>Area</th><th>Vehicle</th><th>Payment</th><th>Ref #</th><th className="amt">Amount</th></tr></thead>
          <tbody>
            {incs.length === 0 ? <tr><td colSpan={8} className="none">No entries.</td></tr> : incs.map((l, i) => (
              <tr key={i}>
                <td className="n">{i + 1}</td>
                <td className="dt">{short(l.date || r.reportDate)}</td>
                <td>{l.name}</td>
                <td>{l.area}</td>
                <td>{l.vehicle}</td>
                <td>{PAYMENT_LABEL[l.paymentType]}</td>
                <td>{l.ref}{(l.proofs?.length ?? 0) > 0 ? `${l.ref ? " " : ""}(${l.proofs!.length} receipt${l.proofs!.length > 1 ? "s" : ""})` : ""}</td>
                <td className="amt">{cell(l.amount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={7}>Total Benta</td><td className="amt">{peso(t.totalBenta)}</td></tr></tfoot>
        </table>
      </section>

      <section className="ps-section">
        <h2>Nagastos <small>expenses: money released</small></h2>
        <table className="ps-table">
          <colgroup><col className="n" /><col className="dt" /><col /><col className="cat" /><col className="ref" /><col className="amt" />{p.showStatus && <col className="st" />}</colgroup>
          <thead><tr><th className="n">#</th><th>Date</th><th>Name</th><th>Category</th><th>Slip #</th><th className="amt">Amount</th>{p.showStatus && <th>Status</th>}</tr></thead>
          <tbody>
            {exps.length === 0 ? <tr><td colSpan={p.showStatus ? 7 : 6} className="none">No entries.</td></tr> : exps.map((l, i) => (
              <tr key={i}>
                <td className="n">{i + 1}</td>
                <td className="dt">{short(l.date || r.reportDate)}</td>
                <td>{l.name}</td>
                <td>{CATEGORY_LABEL[l.category]}</td>
                <td>{l.status === "DONE" && l.slip ? l.slip.number : l.receiptNo}</td>
                <td className="amt">{cell(l.amount)}</td>
                {p.showStatus && <td>{l.status === "DONE" ? "Done" : "Pending"}</td>}
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={5}>Total Gastos</td><td className="amt">{peso(t.totalGastos)}</td>{p.showStatus && <td />}</tr></tfoot>
        </table>
      </section>

      {p.showStatus && done.length > 0 && (
        <section className="ps-section">
          <h2>Liquidation <small>money released, what was spent, sukli returned</small></h2>
          <table className="ps-table">
            <colgroup><col className="n" /><col /><col className="ref" /><col className="amt" /><col /><col className="amt" /><col className="amt" /></colgroup>
            <thead><tr><th className="n">#</th><th>Name</th><th>Slip #</th><th className="amt">Given</th><th>Spent on</th><th className="amt">Spent</th><th className="amt">Sukli</th></tr></thead>
            <tbody>
              {done.map((l, i) => { const q = liquidationOf(l); return (
                <tr key={i}>
                  <td className="n">{i + 1}</td>
                  <td>{l.name}</td>
                  <td>{l.slip?.number ?? l.receiptNo}</td>
                  <td className="amt">{peso(q.given)}</td>
                  <td>{q.items.length ? q.items.map((it) => `${it.label} ${peso(it.cents)}`).join(", ") : q.text}</td>
                  <td className="amt">{peso(q.spent)}</td>
                  <td className="amt">{peso(q.sukli)}</td>
                </tr>
              ); })}
            </tbody>
            <tfoot><tr><td colSpan={3}>Total</td><td className="amt">{peso(done.reduce((n, l) => n + liquidationOf(l).given, 0))}</td><td /><td className="amt">{peso(done.reduce((n, l) => n + liquidationOf(l).spent, 0))}</td><td className="amt">{peso(done.reduce((n, l) => n + liquidationOf(l).sukli, 0))}</td></tr></tfoot>
          </table>
        </section>
      )}

      <section className="ps-section ps-cash">
        <div className="ps-remarks">
          <h2>Remarks</h2>
          <div className="ps-remarks-box">{p.remarks}</div>
        </div>
        <div>
          <h2>Cash summary</h2>
          <dl className="ps-sum">
            <div><dt>Allowance (starting cash)</dt><dd>{peso(t.allowance)}</dd></div>
            <div><dt>Total Benta (all sales)</dt><dd>{peso(t.totalBenta)}</dd></div>
            <div className="sub"><dt>less: not cash (GCash / bank / utang)</dt><dd>- {peso(t.nonCashBenta)}</dd></div>
            <div><dt>Cash Benta</dt><dd>{peso(t.cashBenta)}</dd></div>
            <div className="rule"><dt>Allowance + Cash Benta</dt><dd>{peso(t.cashAvailable)}</dd></div>
            <div><dt>less: Total Gastos</dt><dd>- {peso(t.totalGastos)}</dd></div>
            <div className="sub"><dt>of which Gas</dt><dd>{peso(t.byCategory.GAS)}</dd></div>
            {p.showStatus && <div className="sub"><dt>of which still Pending</dt><dd>{peso(p.pendingCents)}</dd></div>}
            {p.showStatus && <div><dt>plus: Sukli returned</dt><dd>+ {peso(t.totalRemitted)}</dd></div>}
            <div className="big"><dt>MONEY REMIT (expected)</dt><dd>{peso(t.moneyRemit)}</dd></div>
          </dl>
        </div>
      </section>

      <footer className="ps-foot">
        <span>Status: <strong>{r.status}</strong> · Printed <span ref={stamp} /></span>
        <span>Prepared by: <strong>{r.preparedBy.name}</strong></span>
        <span>Approved by: <strong>{r.approvedBy?.name ?? "________________"}</strong>{r.approvedAt ? ` · ${new Date(r.approvedAt).toLocaleString("en-PH")}` : ""}</span>
      </footer>
    </section>
  );
}
