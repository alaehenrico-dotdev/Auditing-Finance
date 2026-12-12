import { Link, Navigate, useParams } from "react-router-dom";
import { useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth";
import { Icon } from "../Icon";
import { PageLoader } from "../Loader";
import "../slips.css";

const ROWS = 10;
const PER_SHEET = 2;

/** The blank no-receipt form to fill in by hand: two to an A4 sheet (half each), one row per item like a liquidation, with the borrower's signature. */
export function FormPrint() {
  const { user, loading } = useAuth();
  const sheets = Math.min(25, Math.max(1, Number(useParams().copies) || 1));
  const copies = sheets * PER_SHEET;
  const [printing, setPrinting] = useState(false);
  const [error, setError] = useState("");
  const print = async () => {
    setPrinting(true);
    setError("");
    try {
      await api.recordFormPrint(copies);
      window.print();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not record the print.");
    } finally {
      setPrinting(false);
    }
  };
  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace />;

  const forms = Array.from({ length: copies }, (_, i) => i);
  const pages = Array.from({ length: Math.ceil(copies / PER_SHEET) }, (_, i) => forms.slice(i * PER_SHEET, (i + 1) * PER_SHEET));

  return (
    <div className="slip-page">
      <div className="slip-toolbar no-print">
        <Link to="/forms" className="back"><Icon name="back" />Back</Link>
        <span>{sheets} A4 sheet{sheets > 1 ? "s" : ""}, {copies} forms (two to a sheet); cut along the dashed line. Print at 100% / "Actual size", no headers or footers.</span>
        <button onClick={print} disabled={printing} aria-busy={printing}><Icon name="print" />Print</button>
      </div>
      {error && <p className="form-error no-print" role="alert">{error}</p>}
      <div className="slip-sheets">
        {pages.map((page, pi) => (
          <div className="nrf-page" key={pi} aria-label={`Sheet ${pi + 1}`}>
            {page.map((ci) => (
          <section className="nrf-sheet" key={ci} aria-label={`No-receipt form ${ci + 1}`}>
            <header>
              <img src="/alaeh-logo.png" alt="" />
              <div><strong>NO OFFICIAL RECEIPT FORM</strong><small>Ala Eh Product Ventures</small></div>
            </header>
            <div className="nrf-top">
              <div className="slip-line"><span>Slip no. (SL- or PN-)</span><i /></div>
            </div>
            <table>
              <thead><tr><th className="n">#</th><th className="dt">Date</th><th className="st">Store name</th><th>Item bought</th><th className="amt">Given (₱)</th><th className="amt">Cost (₱)</th><th className="amt">Sukli (₱)</th></tr></thead>
              <tbody>{Array.from({ length: ROWS }, (_, i) => <tr key={i}><td className="n">{i + 1}</td><td /><td /><td /><td /><td /><td /></tr>)}</tbody>
            </table>
            <div className="slip-sign">
              <div><i /><span>Name and signature of borrower</span></div>
              <div><i /><span>Verified by</span></div>
            </div>
            <footer>The store issued no official receipt for this purchase. I confirm the details above are true.</footer>
          </section>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
