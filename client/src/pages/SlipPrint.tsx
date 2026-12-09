import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { Icon } from "../Icon";
import type { BatchDetail } from "../types";
import "../slips.css";
import { PageLoader } from "../Loader";

const PER_SHEET = 8;

/** The printable cash advance slips: 8 per A4 sheet (2 across, 4 down), numbered from the saved batch. */
export function SlipPrint() {
  const { user, loading } = useAuth();
  const { id } = useParams();
  const [batch, setBatch] = useState<BatchDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user) return;
    api.batch(Number(id)).then((r) => setBatch(r.batch)).catch((e) => setError(e instanceof Error ? e.message : "Could not load the slips."));
  }, [id, user]);

  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace />;

  const back = user.role === "ADMIN" ? "/admin/slips" : "/slips";
  const sheets = batch ? Array.from({ length: Math.ceil(batch.slips.length / PER_SHEET) }, (_, i) => batch.slips.slice(i * PER_SHEET, (i + 1) * PER_SHEET)) : [];
  const printedOn = new Date().toLocaleDateString("en-PH", { dateStyle: "medium" });

  return (
    <div className="slip-page">
      <div className="slip-toolbar no-print">
        <Link to={back} className="back"><Icon name="back" />Back</Link>
        <span>{batch ? `${batch.slips.length} slips on ${sheets.length} A4 sheet${sheets.length > 1 ? "s" : ""}. Print at 100% / "Actual size", margins "Default", no headers or footers.` : ""}</span>
        <button onClick={() => window.print()} disabled={!batch}><Icon name="print" />Print</button>
      </div>
      {error && <p className="form-error no-print" role="alert">{error}</p>}
      {!batch && !error && <div className="no-print"><PageLoader label="Preparing slips" /></div>}
      <div className="slip-sheets">
        {sheets.map((sheet, si) => (
          <section className="slip-sheet" key={si} aria-label={`Sheet ${si + 1}`}>
            {sheet.map((s) => (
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
              </article>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
