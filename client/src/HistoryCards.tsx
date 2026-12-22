import { useState } from "react";
import { Icon } from "./Icon";
import { shortDate } from "./lib/dates";
import { searchWords, slipDigits } from "./lib/cardSearch";

export interface HistItem { date: string; p: number; kind: "e" | "i" | "c" | "s"; status: "pending" | "done" | "sale" | "cash"; late: boolean; name: string; slip: string; amount: string; sub: string; extra: string; canRemove?: boolean; /** A sale sent out with an estimate, not marked Done yet. */ pend?: boolean }
type HistFilter = "all" | "pending" | "overdue" | "done" | "nagastos" | "pumasok" | "cash";
const FILTERS: { id: HistFilter; label: string }[] = [{ id: "all", label: "All" }, { id: "pending", label: "Pending" }, { id: "overdue", label: "Overdue" }, { id: "done", label: "Done" }, { id: "pumasok", label: "Pumasok" }, { id: "cash", label: "Cash" }];
const FILTERS_PLAIN: { id: HistFilter; label: string }[] = [{ id: "all", label: "All" }, { id: "nagastos", label: "Nagastos" }, { id: "pumasok", label: "Pumasok" }, { id: "cash", label: "Cash" }];

const isPend = (i: HistItem) => i.status === "pending" || !!i.pend;

/** Every card on the sheet as a small entry: filter by status, search by anything on it, click to bring it forward. */
export function HistoryCards({ withStatus, items, current, onPick, onAudit, onRemove }: { withStatus: boolean; items: HistItem[]; current: number; onPick: (p: number) => void; onAudit?: () => void; onRemove?: (p: number) => void }) {
  const [filter, setFilter] = useState<HistFilter>("all");
  const [q, setQ] = useState("");
  const count = (f: HistFilter) => items.filter((i) => (f === "all" ? true : f === "pending" ? isPend(i) : f === "overdue" ? i.late : f === "done" ? i.status === "done" : f === "nagastos" ? i.kind === "e" : f === "cash" ? i.kind === "c" || i.kind === "s" : i.kind === "i")).length;
  const words = searchWords(q);
  const shownItems = items.filter((i) => {
    if (filter === "pending" && !isPend(i)) return false;
    if (filter === "overdue" && !i.late) return false;
    if (filter === "done" && i.status !== "done") return false;
    if (filter === "pumasok" && i.kind !== "i") return false;
    if (filter === "nagastos" && i.kind !== "e") return false;
    if (filter === "cash" && i.kind !== "c" && i.kind !== "s") return false;
    if (!words.length) return true;
    const hay = [i.kind === "e" ? "nagastos expense" : i.kind === "c" ? "cash in deposit" : i.kind === "s" ? "starting cash opening" : "pumasok sale", i.status, i.late ? "overdue late" : "", i.name, i.slip, slipDigits(i.slip), i.amount, i.sub, i.extra, i.date, shortDate(i.date), `card ${i.p + 1}`].join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  return (
    <section className="card history-card no-print">
      <div className="hist-head">
        <h2>History</h2>
        <div className="hist-filters" role="group" aria-label="Filter cards">
          {(withStatus ? FILTERS : FILTERS_PLAIN).map((f) => <button key={f.id} className={`hist-chip ${filter === f.id ? "on" : ""}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label} <span>{count(f.id)}</span></button>)}
        </div>
        {onAudit && <button className="ghost dark mini" onClick={onAudit} title="Who did what, and when"><Icon name="history" />Audit trail</button>}
      </div>
      <input className="hist-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, slip #, amount, category…" aria-label="Search cards" />
      <ol className="hist-list">
        {shownItems.length === 0 ? <li className="muted small hist-empty">{items.length === 0 ? "No cards yet." : "No card matches."}</li> : shownItems.map((i) => (
          <li key={i.p} className="hist-row">
            <button className={`hist-card ${i.status} k-${i.kind} ${i.p === current ? "on" : ""}`} onClick={() => onPick(i.p)} title={`#${i.p + 1} · ${i.name.trim() || "(no name)"}${i.sub ? ` · ${i.sub}` : ""} · ${shortDate(i.date)}`}>
              <span className="hist-top"><strong>{i.name.trim() || "(no name)"}</strong><b>{i.amount}</b></span>
              <span className="hist-sub">
                <span className={`hist-tag ${i.late ? "late" : i.status}`}>{i.status === "done" ? "Done" : i.late ? "Overdue" : i.status === "pending" ? (withStatus ? "Pending" : "Nagastos") : i.kind === "c" ? "Deposit" : i.kind === "s" ? "Starting cash" : "Pumasok"}</span>
                {i.pend && withStatus && <span className="hist-tag pending">Pending</span>}
                {i.slip && <span className="slip-tag">{i.slip}</span>}
                <span className="muted hist-date">{shortDate(i.date)}</span>
                {i.sub && <span className="muted hist-cat">{i.sub}</span>}
                <span className="hist-no">#{i.p + 1}</span>
              </span>
            </button>
            {onRemove && <button type="button" className="rm hist-x no-print" disabled={!i.canRemove} title={i.canRemove ? "Remove this slip" : "This slip cannot be removed (it is Done, a deposit, or the sheet is locked)"} aria-label={`Remove card ${i.p + 1}`} onClick={() => onRemove(i.p)}><Icon name="x" /></button>}
          </li>
        ))}
      </ol>
    </section>
  );
}
