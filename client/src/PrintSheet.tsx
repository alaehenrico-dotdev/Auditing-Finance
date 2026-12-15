import { useEffect, useRef } from "react";
import { isPendingIncome } from "./lib/sheetFields";
import { formatPeso, toCents, withdrawnByRole, type SheetTotals } from "./lib/money";
import { CATEGORY_LABEL, PAYMENT_LABEL } from "./lib/labels";
import { accountedFor } from "./lib/liquidation";
import { depositLabel, depositWhen } from "./lib/deposits";
import type { CashInLine, ExpenseLine, IncomeLine, ReportDto } from "./types";
import "./print-sheet.css";
import { statusLabel } from "./lib/statusLabel";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const peso = (c: number) => `₱ ${formatPeso(c)}`;
const cell = (a: string) => (toCents(a) === 0 ? "-" : formatPeso(toCents(a)));
const short = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
// What is left of the amount to account for: given, less what was spent, less the excess handed back.
const balanceOf = (l: ExpenseLine) => String(Math.max(0, toCents(l.amount) - toCents(l.liquidatedAmount) - toCents(l.returnedExcess)) / 100);
const sumCents = (ls: ExpenseLine[], f: (l: ExpenseLine) => number) => ls.reduce((n, l) => n + f(l), 0);
const receiptsNote = (l: ExpenseLine) => ((l.proofs?.length ?? 0) > 0 ? ` (${l.proofs!.length} receipt${l.proofs!.length > 1 ? "s" : ""})` : "");
const used = (l: { name: string; amount: string }) => l.name.trim() !== "" || toCents(l.amount) !== 0;

interface Props {
  report: ReportDto;
  /** The name typed in when printing; it replaces the sheet's own Prepared by. */
  preparedBy?: string;
  branch: string;
  timeStart: string;
  timeEnd: string;
  otApproved: boolean;
  otBy: string;
  expenses: ExpenseLine[];
  incomes: IncomeLine[];
  cashIns: CashInLine[];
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
/** Peso bills and coins counted by hand when the money is handed over. */
const DENOMINATIONS = [1000, 500, 200, 100, 50, 20, 10, 5, 1];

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
  // Done lines, and Pending ones that already have progress saved.
  const accounted = exps.filter((l) => l.status === "DONE" || toCents(l.liquidatedAmount) > 0 || l.returnNote !== "");
  const incs = p.incomes.filter(used);
  const ins = p.cashIns.filter(used);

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
          <colgroup><col className="n" /><col className="dt" /><col /><col /><col /><col className="pay" /><col className="ref" /><col className="ref" /><col className="amt" /></colgroup>
          <thead><tr><th className="n">#</th><th>Date</th><th>Name</th><th>Area</th><th>Vehicle</th><th>Payment</th><th>Slip #</th><th>Ref #</th><th className="amt">Amount</th></tr></thead>
          <tbody>
            {incs.length === 0 ? <tr><td colSpan={9} className="none">No entries.</td></tr> : incs.map((l, i) => (
              <tr key={i}>
                <td className="n">{i + 1}</td>
                <td className="dt">{short(l.date || r.reportDate)}</td>
                <td>{l.name}{(l.estimated ?? "").trim() !== "" && <small className="ps-sub">{isPendingIncome(l) ? `Est. ${peso(toCents(l.estimated))} · pending, not counted` : `Est. ${peso(toCents(l.estimated))}${toCents(l.amount) !== toCents(l.estimated) ? ` · ${toCents(l.amount) < toCents(l.estimated) ? "short" : "over"} ${peso(Math.abs(toCents(l.amount) - toCents(l.estimated)))}${l.gapNote ? `: ${l.gapNote}` : ""}` : ""}`}</small>}</td>
                <td>{l.area}</td>
                <td>{l.vehicle}</td>
                <td>{PAYMENT_LABEL[l.paymentType]}</td>
                <td>{l.slip}</td>
                <td>{l.ref}{(l.proofs?.length ?? 0) > 0 ? `${l.ref ? " " : ""}(${l.proofs!.length} receipt${l.proofs!.length > 1 ? "s" : ""})` : ""}</td>
                <td className="amt">{cell(l.amount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={8}>Total Benta</td><td className="amt">{peso(t.totalBenta)}</td></tr></tfoot>
        </table>
      </section>

      {ins.length > 0 && (
        <section className="ps-section">
          <h2>Deposit <small>float or top-up, not a sale</small></h2>
          <table className="ps-table">
            <colgroup><col className="n" /><col /><col /><col /><col className="amt" /></colgroup>
            <thead><tr><th className="n">#</th><th>From</th><th>Note</th><th>When</th><th className="amt">Amount</th></tr></thead>
            <tbody>
              {ins.map((c, i) => (
                <tr key={i}><td className="n">{i + 1}</td><td>{c.name}</td><td>{c.note}</td><td>{depositWhen(c.at, r.reportDate)}</td><td className="amt">{cell(c.amount)}</td></tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={4}>Total Deposit</td><td className="amt">{peso(t.cashIn)}</td></tr></tfoot>
          </table>
        </section>
      )}

      <section className="ps-section">
        <h2>Nagastos <small>expenses: money released</small></h2>
        <table className="ps-table">
          <colgroup><col className="n" /><col className="dt" /><col /><col className="cat" /><col className="sl" /><col className={p.showStatus ? "amt-s" : "amt"} />{p.showStatus && <><col className="amt-s" /><col className="amt-s" /><col className="amt-s" /><col className="st" /></>}</colgroup>
          <thead><tr><th className="n">#</th><th>Date</th><th>Name</th><th>Category</th><th>Slip #</th><th className={p.showStatus ? "amt-s" : "amt"}>Amount</th>{p.showStatus && <><th className="amt-s">Liquidated</th><th className="amt-s">Returned</th><th className="amt-s">Balance</th><th>Status</th></>}</tr></thead>
          <tbody>
            {exps.length === 0 ? <tr><td colSpan={p.showStatus ? 10 : 6} className="none">No entries.</td></tr> : exps.map((l, i) => (
              <tr key={i}>
                <td className="n">{i + 1}</td>
                <td className="dt">{short(l.date || r.reportDate)}</td>
                <td>{l.name}</td>
                <td>{CATEGORY_LABEL[l.category]}</td>
                <td>{l.status === "DONE" && l.slip ? l.slip.number : l.receiptNo}{receiptsNote(l)}</td>
                <td className={p.showStatus ? "amt-s" : "amt"}>{cell(l.amount)}</td>
                {p.showStatus && <>
                  <td className="amt-s">{cell(l.liquidatedAmount)}</td>
                  <td className="amt-s">{cell(l.returnedExcess)}</td>
                  <td className="amt-s">{cell(balanceOf(l))}</td>
                  <td>{l.status === "DONE" ? "Done" : "Pending"}</td>
                </>}
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={5}>Total Gastos</td><td className={p.showStatus ? "amt-s" : "amt"}>{peso(t.totalGastos)}</td>{p.showStatus && <><td className="amt-s">{peso(sumCents(exps, (l) => toCents(l.liquidatedAmount)))}</td><td className="amt-s">{peso(sumCents(exps, (l) => toCents(l.returnedExcess)))}</td><td className="amt-s">{peso(sumCents(exps, (l) => toCents(balanceOf(l))))}</td><td /></>}</tr></tfoot>
        </table>
      </section>

      {p.showStatus && accounted.length > 0 && (
        <section className="ps-section">
          <h2>Liquidation <small>money released, what was spent, sukli returned</small></h2>
          <table className="ps-table">
            <colgroup><col className="n" /><col /><col className="ref" /><col className="amt" /><col /><col className="amt" /><col className="amt" /><col className="cat" /></colgroup>
            <thead><tr><th className="n">#</th><th>Name</th><th>Slip #</th><th className="amt">Given</th><th>Spent on</th><th className="amt">Spent</th><th className="amt">Sukli</th><th>Settled</th></tr></thead>
            <tbody>
              {accounted.map((l, i) => { const q = accountedFor(l); return (
                <tr key={i}>
                  <td className="n">{i + 1}</td>
                  <td>{l.name}</td>
                  <td>{l.slip?.number ?? l.receiptNo}</td>
                  <td className="amt">{peso(q.given)}</td>
                  <td>{q.items.length ? q.items.map((it) => `${it.label} ${peso(it.cents)}`).join(", ") : q.text}{l.liquidationRemarks && <div><em>Remarks: {l.liquidationRemarks}</em></div>}</td>
                  <td className="amt">{peso(q.spent)}</td>
                  <td className="amt">{peso(q.sukli)}</td>
                  <td>{l.status === "DONE" && l.settledAt ? `${short(l.settledAt.slice(0, 10))}${l.settledBy ? ` · ${l.settledBy.name}` : ""}` : "Pending"}</td>
                </tr>
              ); })}
            </tbody>
            <tfoot><tr><td colSpan={3}>Total</td><td className="amt">{peso(accounted.reduce((n, l) => n + accountedFor(l).given, 0))}</td><td /><td className="amt">{peso(accounted.reduce((n, l) => n + accountedFor(l).spent, 0))}</td><td className="amt">{peso(accounted.reduce((n, l) => n + accountedFor(l).sukli, 0))}</td><td /></tr></tfoot>
          </table>
        </section>
      )}

      <section className="ps-section ps-cash">
        <div className="ps-remarks">
          <h2>Remarks</h2>
          <div className="ps-remarks-box">{p.remarks}</div>
        </div>
        <div className="ps-sumcol">
          <h2>Cash summary</h2>
          <dl className="ps-sum">
            {t.allowance !== 0 && <div><dt>Starting cash</dt><dd>{peso(t.allowance)}</dd></div>}
            <div><dt>Total Benta (all sales)</dt><dd>{peso(t.totalBenta)}</dd></div>
            <div className="sub"><dt>less: not cash (GCash / bank / cheque / utang)</dt><dd>- {peso(t.nonCashBenta)}</dd></div>
            <div><dt>Cash Benta</dt><dd>{peso(t.cashBenta)}</dd></div>
            {ins.map((c, i) => <div className="dep" key={i}><dt>plus: {depositLabel(c.by, c.at, r.reportDate)}</dt><dd>+ {peso(toCents(c.amount))}</dd></div>)}
            <div className="rule"><dt>Cash available</dt><dd>{peso(t.cashAvailable + t.cashIn)}</dd></div>
            <div><dt>less: Total Gastos</dt><dd>- {peso(t.totalGastos)}</dd></div>
            <div className="sub"><dt>of which Gas</dt><dd>{peso(t.byCategory.GAS)}</dd></div>
            {p.showStatus && <div className="sub"><dt>of which still Pending</dt><dd>{peso(p.pendingCents)}</dd></div>}
            {p.showStatus && <div><dt>plus: Sukli returned</dt><dd>+ {peso(t.totalRemitted)}</dd></div>}
            {withdrawnByRole(r.withdrawals).map((w) => <div key={w.role}><dt>less: Withdrawn by {w.role === "ADMIN" ? "Admin" : "Encoder"}</dt><dd>- {peso(w.cents)}</dd></div>)}
            {r.receivedCash === null
              ? <div className="big"><dt>MONEY REMIT (expected)</dt><dd>{peso(t.moneyRemit)}</dd></div>
              : <>
                  <div className="sub"><dt>Expected</dt><dd>{peso(t.moneyRemit)}</dd></div>
                  <div className="sub"><dt>Over / short</dt><dd>{toCents(r.variance ?? "0") > 0 ? "+ " : ""}{peso(toCents(r.variance ?? "0"))}</dd></div>
                  <div className="big"><dt>MONEY REMIT (received)</dt><dd>{peso(toCents(r.receivedCash))}</dd></div>
                </>}
          </dl>
          {r.receivedCash !== null && <p className="ps-note">{r.varianceNote}</p>}
        </div>
      <div className="ps-denoms">
        <table className="ps-table">
          <thead><tr><th colSpan={2}>Money remitted</th><th>Total</th></tr></thead>
          <tbody>{DENOMINATIONS.map((d) => <tr key={d}><td className="den">{d} x</td><td className="eq">=</td><td /></tr>)}</tbody>
          <tfoot><tr><td colSpan={2} className="eq">TOTAL:</td><td /></tr></tfoot>
        </table>
      </div>
      </section>


      <footer className="ps-foot">
        <span>Status: <strong>{statusLabel(r.status)}</strong> · Printed <span ref={stamp} /></span>
        <span>Prepared by: <strong>{p.preparedBy || r.preparedBy.name}</strong></span>
        <span>Approved by: <strong>{r.approvedBy?.name ?? "________________"}</strong>{r.approvedAt ? ` · ${new Date(r.approvedAt).toLocaleString("en-PH")}` : ""}</span>
      </footer>
    </section>
  );
}
