import { useCallback, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { Icon } from "../Icon";
import { Pager } from "../Pager";
import { usePagedList } from "../hooks/usePagedList";
import { ListSkeleton } from "../Loader";
import "../slips.css";

/**
 * The blank "no official receipt" form. When a store gives no receipt, the person is handed one of these: they fill it in
 * by hand and sign it, and the encoder photographs it with the QR code at Mark done, like any receipt.
 */
export function Forms() {
  const nav = useNavigate();
  const [sheets, setSheets] = useState(1);
  const fetchPrints = useCallback((offset: number, limit: number) => api.formPrints(offset, limit), []);
  const prints = usePagedList(fetchPrints, 10);
  return (
    <main className="page">
      <Link to="/" className="back"><Icon name="back" />Back</Link>
      <section className="card slip-gen">
        <div className="slip-gen-copy">
          <h2>No-receipt form</h2>
          <p className="muted small">For a purchase where the store gave no official receipt. Each A4 sheet holds two forms: print, cut in half and hand one out. The borrower lists each item with its date, store, given, cost and sukli, and signs it. Then scan the QR code at Mark done and upload a photo of the signed form as the receipt.</p>
        </div>
        <div className="slip-gen-ctl">
          <div className="sheet-stepper" role="group" aria-label="How many sheets">
            <button type="button" className="ghost" onClick={() => setSheets((n) => Math.max(1, n - 1))} disabled={sheets <= 1} aria-label="One sheet fewer">−</button>
            <output aria-live="polite"><b>{sheets}</b><span>sheet{sheets > 1 ? "s" : ""} · {sheets * 2} forms</span></output>
            <button type="button" className="ghost" onClick={() => setSheets((n) => Math.min(25, n + 1))} disabled={sheets >= 25} aria-label="One sheet more">+</button>
          </div>
          <button className="gen-btn" onClick={() => nav(`/forms/print/${sheets}`)}><Icon name="print" />Print sheet{sheets > 1 ? "s" : ""}</button>
        </div>
      </section>

      <section className="card">
        <h2>Print history</h2>
        {prints.error && <p className="form-error" role="alert">{prints.error}</p>}
        {prints.data === null ? <ListSkeleton /> : prints.data.prints.length === 0 ? <p className="empty">No forms printed yet.</p> : (
          <div className="scroll">
            <table className="list">
              <thead><tr><th>Printed</th><th>By</th><th className="num">Forms</th></tr></thead>
              <tbody>
                {prints.data.prints.map((p) => (
                  <tr key={p.id}>
                    <td>{new Date(p.at).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" })}</td>
                    <td>{p.by}</td>
                    <td className="num">{p.copies}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={prints.page} pageSize={prints.pageSize} total={prints.total} loading={prints.loading} onPage={prints.goToPage} onPageSize={prints.setPageSize} label="Print history pages" />
      </section>
    </main>
  );
}
