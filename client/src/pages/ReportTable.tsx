import { Link } from "react-router-dom";
import { Icon } from "../Icon";
import { statusLabel } from "../lib/statusLabel";
import { formatPeso, toCents } from "../lib/money";
import type { ReportSummary } from "../types";

export const longDate = (iso: string) =>
  new Date(iso + "T00:00:00").toLocaleDateString("en-PH", { weekday: "short", year: "numeric", month: "short", day: "numeric" });

export function StatusChip({ status }: { status: string }) {
  return <span className={`chip ${status.toLowerCase()}`}>{statusLabel(status)}</span>;
}

/** Shared list of sheets. `base` is the route prefix each row links to. */
export function ReportTable({ rows, base, showPreparer, onRemove }: { rows: ReportSummary[]; base: string; showPreparer?: boolean; /** When given, DRAFT rows get an X (the server only removes a draft with nothing on it). */ onRemove?: (r: ReportSummary) => void }) {
  if (rows.length === 0) return <p className="empty">Nothing here yet.</p>;
  return (
    <div className="scroll">
      <table className="list sheets-table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Sheet #</th>
            {showPreparer && <th>Prepared by</th>}
            <th>Status</th>
            <th className="num">Total Gastos</th>
            <th className="num">Total Benta</th>
            <th className="num">Money Remit</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td><Link to={`${base}/${r.id}`}>{longDate(r.reportDate)}</Link></td>
              <td>#{r.no}</td>
              {showPreparer && <td>{r.preparedBy.name}</td>}
              <td className="sheet-status" title={r.status === "RETURNED" && r.returnReason ? r.returnReason : undefined}>
                <StatusChip status={r.status} />
                {r.status === "RETURNED" && r.returnReason && <small className="muted"> {r.returnReason}</small>}
              </td>
              <td className="num">₱ {formatPeso(toCents(r.totals.totalGastos))}</td>
              <td className="num">₱ {formatPeso(toCents(r.totals.totalBenta))}</td>
              <td className="num strong">₱ {formatPeso(toCents(r.totals.moneyRemit))}</td>
              <td className="num">
                <Link to={`${base}/${r.id}`}>Open <Icon name="open" /></Link>
                {onRemove && r.status === "DRAFT" && <button type="button" className="rm" title="Remove this empty draft" aria-label={`Remove the draft for ${r.reportDate}`} onClick={() => onRemove(r)}><Icon name="x" /></button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
