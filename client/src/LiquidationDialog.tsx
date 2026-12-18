import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatPeso } from "./lib/money";
import { liquidationOf } from "./lib/liquidation";
import { CATEGORY_LABEL } from "./lib/labels";
import { Icon } from "./Icon";
import { ProofPreview, ProofThumb } from "./ProofPreview";
import type { ExpenseLine, ProofRef } from "./types";

const money = (c: number) => `₱ ${formatPeso(c)}`;

/** A read-only look at a Done slip: what was given, what it was spent on, the sukli, and the receipts. */
export function LiquidationDialog({ line, date, onClose }: { line: ExpenseLine; date: string; onClose: () => void }) {
  const q = liquidationOf(line);
  const [view, setView] = useState<ProofRef | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !view) close.current(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [view]);
  const when = new Date(date + "T00:00:00").toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
  const proofs = line.proofs ?? [];
  return createPortal(
    <div className="dialog-back no-print" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="card dialog dialog-box liq-box" role="dialog" aria-modal="true" aria-label="Liquidation summary">
        <div className="dialog-head">
          <h2>Liquidation summary</h2>
          <button type="button" className="liq-close" onClick={onClose} aria-label="Close" title="Close"><Icon name="x" size={18} /></button>
        </div>
        <p className="liq-who"><strong>{line.name.trim() || "(no name)"}</strong>{(line.slip?.number || line.receiptNo) && <span className="slip-tag">{line.slip?.number ?? line.receiptNo}</span>}</p>
        <p className="muted small">{CATEGORY_LABEL[line.category]} · {when}{line.settledAt ? ` · Done ${new Date(line.settledAt).toLocaleString("en-PH")}${line.settledBy ? ` by ${line.settledBy.name}` : ""}` : ""}</p>
        <div className="liq-sum"><span>Given <strong>{money(q.given)}</strong></span><span>Spent <strong>{money(q.spent)}</strong></span><span>{q.owed > 0 ? "To be paid back" : "Sukli returned"} <strong>{money(q.owed > 0 ? q.owed : q.sukli)}</strong></span></div>
        {q.items.length > 0 && (
          <>
            <h3 className="liq-h">What was spent</h3>
            <ul className="liq-spent">{q.items.map((it, i) => <li key={i}><span>{it.label}</span><b>{money(it.cents)}</b></li>)}</ul>
          </>
        )}
        {q.text && <p className="muted small">{q.text}</p>}
        <h3 className="liq-h">Receipts ({proofs.length})</h3>
        {proofs.length === 0 ? <p className="muted small">No receipt on file.</p> : <div className="capture-thumbs">{proofs.map((p) => <ProofThumb key={p.id} proof={p} onOpen={() => setView(p)} />)}</div>}
      </section>
      {view && <ProofPreview proof={view} onClose={() => setView(null)} />}
    </div>,
    document.body,
  );
}
