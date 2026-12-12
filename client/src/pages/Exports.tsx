import { useCallback, useState } from "react";
import { api } from "../api";
import { Icon } from "../Icon";
import { ListSkeleton, Spinner } from "../Loader";
import { Pager } from "../Pager";
import { useToast } from "../Toaster";
import { usePagedList } from "../hooks/usePagedList";
import type { ExportEntry } from "../types";

const KIND_LABEL = { summary: "Sheet totals", lines: "All lines", pdf: "Sheet PDF" } as const;
const when = (iso: string) => new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });
const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const monthStart = () => { const d = new Date(); return iso(new Date(d.getFullYear(), d.getMonth(), 1)); };

/** Admin-only: export sheets to CSV and download any earlier export again, exactly as it was handed over. */
export function Exports() {
  const toast = useToast();
  const [kind, setKind] = useState<ExportEntry["kind"]>("summary");
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(() => iso(new Date()));
  const [making, setMaking] = useState(false);
  const [downloading, setDownloading] = useState(0);
  const fetchPage = useCallback((offset: number, limit: number) => api.exportsList(offset, limit), []);
  const list = usePagedList(fetchPage, 10);

  async function download(e: ExportEntry) {
    setDownloading(e.id);
    try { await api.downloadExport(e); } catch (err) { toast.error(err instanceof Error ? err.message : "Could not download."); } finally { setDownloading(0); }
  }

  async function make() {
    setMaking(true);
    try {
      const { export: made } = await api.createExport({ kind, from, to });
      list.reload();
      await api.downloadExport(made);
      toast.ok(`Exported ${made.rows} row(s). It is also in the history below.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export.");
    } finally { setMaking(false); }
  }

  return (
    <main className="page">
      <section className="card audit">
        <h2>Exports</h2>
        <p className="muted small">Export published and approved sheets to a CSV that opens in Excel, or to a PDF with the tables. Drafts are never included. Every export, including each PDF an encoder exports from a sheet, is kept below with who made it and when, so it can be downloaded again.</p>
        <div className="export-form">
          <label>What
            <select value={kind} onChange={(e) => setKind(e.target.value as ExportEntry["kind"])}>
              <option value="summary">Sheet totals (one row per sheet)</option>
              <option value="lines">All lines (expenses, sales, deposits, withdrawals)</option>
              <option value="pdf">Sheet PDF (one page per sheet, with the tables)</option>
            </select>
          </label>
          <label>From<input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>To<input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
          <button onClick={() => void make()} disabled={making || !from || !to} aria-busy={making}>{making ? <Spinner /> : <Icon name="download" />}{making ? "Exporting…" : "Export"}</button>
        </div>

        <h3>History</h3>
        {list.error && <p className="form-error" role="alert">{list.error}</p>}
        {!list.data ? list.error ? null : <ListSkeleton rows={3} /> : list.data.exports.length === 0 ? <p className="empty">No exports yet.</p> : (
          <div className="audit-scroll">
            <table className="audit-table">
              <thead><tr><th>When</th><th>Who</th><th>What</th><th>Sheets from</th><th>Rows</th><th>Size</th><th /></tr></thead>
              <tbody>
                {list.data.exports.map((e) => (
                  <tr key={e.id}>
                    <td>{when(e.at)}</td>
                    <td>{e.by}</td>
                    <td>{KIND_LABEL[e.kind]}</td>
                    <td>{e.from} to {e.to}</td>
                    <td>{e.rows}</td>
                    <td>{size(e.size)}</td>
                    <td><button className="mini ghost dark" disabled={downloading === e.id} aria-busy={downloading === e.id} onClick={() => void download(e)}>{downloading === e.id ? <Spinner size={12} /> : <Icon name="download" />}Download</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={list.page} pageSize={list.pageSize} total={list.total} loading={list.loading} onPage={list.goToPage} onPageSize={list.setPageSize} label="Export history pages" />
      </section>
    </main>
  );
}
