import { useCallback, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api";
import type { SlipKind } from "../lib/slips";
import { BgIcon, Icon } from "../Icon";
import { Pager } from "../Pager";
import { usePagedList } from "../hooks/usePagedList";
import { formatPeso, toCents } from "../lib/money";
import "../slips.css";
import { longDate } from "./ReportTable";
import { ListSkeleton, Spinner } from "../Loader";

const when = (iso: string) => new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });

/**
 * Slips of both kinds: Nagastos (cash advance) and Pumasok na Pera. The encoder generates a numbered batch (8 to an
 * A4 sheet) and prints it; the numbers are saved, so a slip number typed on a sheet line can be matched against this
 * record. The admin sees the same list, read only.
 */
export function Slips({ canGenerate }: { canGenerate: boolean }) {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const kind: SlipKind = params.get("kind") === "pumasok" ? "PUMASOK" : "CASH_ADVANCE";
  const pumasok = kind === "PUMASOK";
  const noun = pumasok ? "Pumasok na Pera slips" : "cash advance slips";
  const [sheets, setSheets] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const fetchBatches = useCallback((offset: number, limit: number) => api.batches(offset, limit, kind), [kind]);
  const batches = usePagedList(fetchBatches, 10);

  const [filter, setFilter] = useState<"open" | "used" | "all">("open");
  const fetchSlips = useCallback((offset: number, limit: number) => api.slips(filter, offset, limit, kind), [filter, kind]);
  const slips = usePagedList(fetchSlips, 10);

  const generate = async () => {
    setBusy(true);
    setError("");
    try {
      const { batch } = await api.createBatch(sheets * 8, kind);
      void nav(`/slips/print/${batch.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not generate the slips.");
      setBusy(false);
    }
  };

  const base = canGenerate ? "/reports" : "/admin/reports";

  return (
    <main className="page">
      <Link to="/" className="back"><Icon name="back" />Back</Link>

      <div className="tabs" role="tablist" aria-label="Slip type">
        <button type="button" role="tab" aria-selected={!pumasok} className={pumasok ? "" : "on"} onClick={() => setParams({})}>Nagastos <small>cash advance</small></button>
        <button type="button" role="tab" aria-selected={pumasok} className={pumasok ? "on" : ""} onClick={() => setParams({ kind: "pumasok" })}>Pumasok na Pera <small>money in</small></button>
      </div>

      {canGenerate && (
        <section className="card slip-gen">
          <div className="slip-gen-copy">
            <h2>Generate {noun}</h2>
            <p className="muted small">Each slip gets its own number, saved here. They print 8 to an A4 sheet; cut along the dashed lines.</p>
          </div>
          <div className="slip-gen-ctl">
            <div className="sheet-stepper" role="group" aria-label="How many sheets">
              <button type="button" className="ghost" onClick={() => setSheets((n) => Math.max(1, n - 1))} disabled={busy || sheets <= 1} aria-label="One sheet fewer">−</button>
              <output aria-live="polite"><b>{sheets}</b><span>sheet{sheets > 1 ? "s" : ""} · {sheets * 8} slips</span></output>
              <button type="button" className="ghost" onClick={() => setSheets((n) => Math.min(10, n + 1))} disabled={busy || sheets >= 10} aria-label="One sheet more">+</button>
            </div>
            <div className="sheet-preview" aria-hidden="true">{Array.from({ length: 8 }, (_, i) => <i key={i} />)}</div>
            <button className="gen-btn" onClick={generate} disabled={busy} aria-busy={busy}><BgIcon name="print" size={44} /><Icon name="print" />{busy ? <><Spinner />Generating…</> : "Generate and print"}</button>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
        </section>
      )}

      <section className="card">
        <h2>Print runs</h2>
        {batches.error && <p className="form-error" role="alert">{batches.error}</p>}
        {batches.data === null ? <ListSkeleton /> : batches.data.batches.length === 0 ? <p className="empty">No {noun} generated yet.</p> : (
          <div className="scroll">
            <table className="list">
              <thead><tr><th>Generated</th><th>By</th><th>Numbers</th><th>Print</th><th className="num">Used</th><th /></tr></thead>
              <tbody>
                {batches.data.batches.map((b) => (
                  <tr key={b.id}>
                    <td>{when(b.createdAt)}</td>
                    <td>{b.createdBy.name}</td>
                    <td>{b.from} to {b.to} <small>({b.count})</small></td>
                    <td>{b.printCount === 0 ? <span className="chip returned">Not printed</span> : <span className="chip approved" title={b.printedBy ? `First printed by ${b.printedBy}` : undefined}>{b.printCount === 1 ? "Printed" : `Printed ${b.printCount}×`}</span>}</td>
                    <td className="num">{b.used} / {b.count}</td>
                    <td className="num"><Link className="mini link" to={`/slips/print/${b.id}`}><Icon name="print" />{b.printCount === 0 ? "Print" : "Reprint"}</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={batches.page} pageSize={batches.pageSize} total={batches.total} loading={batches.loading} onPage={batches.goToPage} onPageSize={batches.setPageSize} label="Print runs pages" />
      </section>

      <section className="card">
        <h2>Slips</h2>
        <div className="open-row">
          <label className="field">
            <span>Show</span>
            <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Slip filter">
              <option value="open">Unused</option>
              <option value="used">Used</option>
              <option value="all">All</option>
            </select>
          </label>
        </div>
        {slips.error && <p className="form-error" role="alert">{slips.error}</p>}
        {slips.data === null ? <ListSkeleton /> : slips.data.slips.length === 0 ? <p className="empty">Nothing here.</p> : (
          <div className="scroll">
            <table className="list">
              <thead><tr><th>Slip</th><th>Status</th><th>Used for</th><th className="num">Amount</th></tr></thead>
              <tbody>
                {slips.data.slips.map((s) => (
                  <tr key={s.id}>
                    <td><strong>{s.number}</strong></td>
                    <td><span className={`chip ${s.used ? "approved" : "published"}`}>{s.used ? "Used" : "Unused"}</span></td>
                    <td>{s.usedFor ? <><Link to={`${base}/${s.usedFor.reportId}`}>{longDate(s.usedFor.reportDate)}</Link> · {s.usedFor.name}</> : s.used ? "On a sheet you cannot see" : ""}</td>
                    <td className="num">{s.usedFor ? `₱ ${formatPeso(toCents(s.usedFor.amount))}` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={slips.page} pageSize={slips.pageSize} total={slips.total} loading={slips.loading} onPage={slips.goToPage} onPageSize={slips.setPageSize} label="Slips pages" />
      </section>
    </main>
  );
}
