import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fetchProof } from "./api";
import { Icon } from "./Icon";
import type { ExpenseLine, ProofRef } from "./types";

/** One button per attached receipt; each opens the file in a new tab. On paper it just says how many are attached. */
export function ReceiptButtons({ proofs }: { proofs: ProofRef[] }) {
  const [view, setView] = useState<ProofRef | null>(null);
  if (proofs.length === 0) return <span className="muted">-</span>;
  return (
    <span className="receipts">
      {proofs.map((p, i) => (
        <button key={p.id} type="button" className="mini link no-print" title={p.name} onClick={() => setView(p)}>
          <Icon name="file" />{proofs.length > 1 ? `Receipt ${i + 1}` : "View receipt"}
        </button>
      ))}
      <span className="print-only">{proofs.length} attached</span>
      {view && <ProofPreview proof={view} onClose={() => setView(null)} />}
    </span>
  );
}

/** Under a Done expense in the Nagastos table: its approval slip number (receipts are on the Remitted card). */
export function Receipts({ line }: { line: ExpenseLine }) {
  if (!line.slip) return null;
  return (
    <div className="receipts">
      {line.slip && <span className="slip-tag" title="Approval slip this money was released against">{line.slip.number}</span>}
    </div>
  );
}

/** Shows one receipt in a dialog over the page: images inline, PDFs in a frame. */
function ProofPreview({ proof, onClose }: { proof: ProofRef; onClose: () => void }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    let made = "";
    let gone = false;
    fetchProof(proof.id)
      .then((b) => { if (gone) return; made = URL.createObjectURL(b); setUrl(made); })
      .catch((e) => !gone && setError(e instanceof Error ? e.message : "Could not open the receipt."));
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    window.addEventListener("keydown", key);
    return () => { gone = true; if (made) URL.revokeObjectURL(made); window.removeEventListener("keydown", key); };
  }, [proof.id]);
  const isPdf = proof.mime === "application/pdf";
  return createPortal(
    <div className="dialog-back no-print" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog-box proof-preview" role="dialog" aria-modal="true" aria-label={`Receipt ${proof.name}`}>
        <div className="dialog-head">
          <h2 title={proof.name}>{proof.name}</h2>
          <button type="button" className="mini" onClick={onClose}>Close</button>
        </div>
        <div className="proof-view">
          {error ? <p className="form-error">{error}</p>
            : !url ? <p className="muted">Loading…</p>
            : isPdf ? <iframe src={url} title={proof.name} />
            : <img src={url} alt={proof.name} />}
        </div>
      </div>
    </div>,
    document.body,
  );
}
