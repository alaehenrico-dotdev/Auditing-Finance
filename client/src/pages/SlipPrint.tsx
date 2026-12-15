import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { Link, Navigate, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { useDialog } from "../Dialogs";
import { Icon } from "../Icon";
import type { BatchDetail } from "../types";
import "../slips.css";
import { PageLoader } from "../Loader";

const PER_SHEET = 8;

/** The printable slips, cash advance or Pumasok na Pera: 8 per A4 sheet (2 across, 4 down), numbered from the saved batch. */
export function SlipPrint() {
  const { user, loading } = useAuth();
  const { id } = useParams();
  const [batch, setBatch] = useState<BatchDetail | null>(null);
  const [error, setError] = useState("");
  const dialog = useDialog();
  /** Which copy is on the paper: 1 is the original, 2 and up are reprints and are stamped so a duplicate is visible. */
  const [copy, setCopy] = useState(1);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    if (!user) return;
    api.batch(Number(id)).then((r) => setBatch(r.batch)).catch((e) => setError(e instanceof Error ? e.message : "Could not load the slips."));
  }, [id, user]);

  /** Counts the print before the paper comes out. A batch already printed needs a reason first. */
  const print = async () => {
    if (!batch || printing) return;
    setPrinting(true);
    setError("");
    try {
      let reason: string | undefined;
      if ((batch.printCount ?? 0) > 0) {
        const used = batch.used ?? 0;
        const asked = await dialog.ask({
          title: "Print these slips again?",
          message: `These slips were already printed${batch.printedAt ? ` on ${new Date(batch.printedAt).toLocaleDateString("en-PH", { dateStyle: "medium" })}` : ""}. ${used > 0 ? `${used} of them ${used > 1 ? "are" : "is"} already used on a sheet. ` : ""}Two paper slips with the same number cause confusion: destroy the old printout first. The copy is stamped REPRINT and the reason is recorded.`,
          label: "Reason (required)", minLength: 3, confirmLabel: "Reprint", icon: "print",
        });
        if (!asked) return;
        reason = asked;
      }
      const r = await api.printBatch(batch.id, reason);
      flushSync(() => { setCopy(r.printCount); setBatch({ ...batch, printCount: r.printCount, printedAt: batch.printedAt ?? new Date().toISOString() }); });
      window.print();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not record the print.");
    } finally {
      setPrinting(false);
    }
  };

  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace />;

  const pumasok = batch?.kind === "PUMASOK";
  const back = (user.role === "ADMIN" ? "/admin/slips" : "/slips") + (pumasok ? "?kind=pumasok" : "");
  const sheets = batch ? Array.from({ length: Math.ceil(batch.slips.length / PER_SHEET) }, (_, i) => batch.slips.slice(i * PER_SHEET, (i + 1) * PER_SHEET)) : [];
  const printedOn = new Date().toLocaleDateString("en-PH", { dateStyle: "medium" });

  return (
    <div className="slip-page">
      <div className="slip-toolbar no-print">
        <Link to={back} className="back"><Icon name="back" />Back</Link>
        {batch && (batch.printCount ?? 0) > 0 ? <b className="print-state">Printed {batch.printCount}×</b> : null}
        <span>{batch ? `${batch.slips.length} slips on ${sheets.length} A4 sheet${sheets.length > 1 ? "s" : ""}. Print at 100% / "Actual size", margins "Default", no headers or footers.` : ""}</span>
        <button onClick={print} disabled={!batch || printing} aria-busy={printing}><Icon name="print" />Print</button>
      </div>
      {error && <p className="form-error no-print" role="alert">{error}</p>}
      {!batch && !error && <div className="no-print"><PageLoader label="Preparing slips" /></div>}
      <div className="slip-sheets">
        {sheets.map((sheet, si) => (
          <section className="slip-sheet" key={si} aria-label={`Sheet ${si + 1}`}>
            {sheet.map((s) => (
              pumasok ? <PumasokSlip key={s.id} number={s.number} copy={copy} printedOn={printedOn} /> : (
              <article className="slip" key={s.id}>
                <header>
                  <img src="/alaeh-logo.png" alt="" />
                  <div>
                    <strong>CASH ADVANCE SLIP</strong>
                    <small>Ala Eh Product Ventures</small>
                  </div>
                  <div className="slip-no"><small>No.</small>{s.number}</div>
                </header>
                <div className="slip-line"><span>Date / time issued</span><i /></div>
                <div className="slip-line"><span>Name</span><i /></div>
                <div className="slip-line"><span>Purpose</span><i /></div>
                <div className="slip-line"><span>Amount ₱</span><i /></div>
                <div className="slip-sign">
                  <div><i /><span>Approved by</span></div>
                  <div><i /><span>Received by</span></div>
                </div>
                <footer>Valid for 24 hours from the time issued. Return this slip with the receipt and any sukli. · Printed {printedOn}</footer>
                {copy > 1 && <div className="slip-reprint" aria-hidden="true">REPRINT #{copy - 1}</div>}
              </article>
              )
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

const PAYMENTS = ["Cash", "GCash", "Bank", "Cheque", "Credit"];

/** A delivery slip for money coming in: handed out with the goods, filled by hand, matched to a sale line by its number. */
function PumasokSlip({ number, copy, printedOn }: { number: string; copy: number; printedOn: string }) {
  return (
    <article className="slip slip-in">
<header>
        <img src="/alaeh-logo.png" alt="" />
        <div>
          <strong>PUMASOK SLIP</strong>
          <small>Ala Eh Product Ventures</small>
        </div>
        <div className="slip-no"><small>No.</small>{number}</div>
      </header>
      <div className="slip-line"><span>Date</span><i /></div>
      <div className="slip-line"><span>Name</span><i /></div>
      <div className="slip-pair">
        <div className="slip-line"><span>Area</span><i /></div>
        <div className="slip-line"><span>Vehicle</span><i /></div>
      </div>
      <div className="slip-pay"><span>Payment</span>{PAYMENTS.map((p) => <label key={p}><b />{p}</label>)}</div>
      <div className="slip-pair">
        <div className="slip-line"><span>Ref #</span><i /></div>
        <div className="slip-line"><span>Estimated ₱</span><i /></div>
      </div>
      <div className="slip-line"><span>Amount ₱</span><i /></div>
      <div className="slip-sign">
        <div><i /><span>Released by</span></div>
        <div><i /><span>Received by</span></div>
      </div>
      <footer>Return this slip with the money received. Short or over needs a reason. · Printed {printedOn}</footer>
      {copy > 1 && <div className="slip-reprint" aria-hidden="true">REPRINT #{copy - 1}</div>}
    </article>
  );
}
