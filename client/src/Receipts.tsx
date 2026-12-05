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
export function ProofPreview({ proof, onClose }: { proof: ProofRef; onClose: () => void }) {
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

/**
 * Receipts on a sales line: one button per attached file (opens it) and, for the encoder while the sheet is open,
 * an Attach button. `compact` shows icons only, for the table cell.
 */
export function ReceiptAttach({ proofs, onFiles, ready, notReadyReason, busy, compact, label }: {
  proofs: ProofRef[];
  /** Absent when receipts cannot be added (admin, or a locked sheet): the attached ones can still be opened. */
  onFiles?: (files: File[]) => void;
  ready: boolean;
  notReadyReason: string;
  busy?: boolean;
  compact?: boolean;
  label: string;
}) {
  const [view, setView] = useState<ProofRef | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  const full = proofs.length >= 4;
  return (
    <span className="receipts receipt-attach">
      {proofs.map((p, i) => (
        <button key={p.id} type="button" className="mini link no-print" title={p.name} aria-label={`${label}: view receipt ${i + 1}`} onClick={() => setView(p)}>
          <Icon name="file" />{compact ? (proofs.length > 1 ? i + 1 : "") : `Receipt ${i + 1}`}
        </button>
      ))}
      {proofs.length > 0 && <span className="print-only">{proofs.length} attached</span>}
      {onFiles && (
        <>
          <input ref={pick} type="file" hidden multiple accept="image/jpeg,image/png,image/webp,application/pdf" aria-label={`${label}: choose receipt files`}
            onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ""; if (f.length) onFiles(f); }} />
          <button type="button" className="mini no-print" disabled={busy || !ready || full} onClick={() => pick.current?.click()}
            title={full ? "At most 4 receipts per line" : ready ? "Attach a photo or PDF of the payment" : notReadyReason} aria-label={`${label}: attach receipt`}>
            <Icon name="upload" />{compact ? "" : "Attach receipt"}
          </button>
        </>
      )}
      {view && <ProofPreview proof={view} onClose={() => setView(null)} />}
    </span>
  );
}
