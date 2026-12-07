import { useState } from "react";
import { CaptureDialog } from "./CaptureQr";
import { ProofGallery, ProofPreview } from "./ProofPreview";
import { Icon } from "./Icon";
import type { ExpenseLine, ProofRef } from "./types";

export { ProofPreview };

/** One button that opens every attached receipt together. On paper it just says how many are attached. */
export function ReceiptButtons({ proofs }: { proofs: ProofRef[] }) {
  const [open, setOpen] = useState(false);
  if (proofs.length === 0) return <span className="muted">-</span>;
  return (
    <span className="receipts">
      <button type="button" className="mini link no-print" onClick={() => setOpen(true)} title="Show all the uploaded receipts">
        <Icon name="file" />{proofs.length === 1 ? "View receipt" : `View receipts (${proofs.length})`}
      </button>
      <span className="print-only">{proofs.length} attached</span>
      {open && <ProofGallery proofs={proofs} onClose={() => setOpen(false)} />}
    </span>
  );
}

/** Under a Done expense in the Nagastos table: its cash advance slip number (receipts are on the Remitted card). */
export function Receipts({ line }: { line: ExpenseLine }) {
  if (!line.slip) return null;
  return (
    <div className="receipts">
      {line.slip && <span className="slip-tag" title="Cash advance slip this money was released against">{line.slip.number}</span>}
    </div>
  );
}

/**
 * Receipts on a sales line: one button per attached file (opens it) and, for the encoder while the sheet is open,
 * a button that shows a QR code so the receipt can be photographed with a phone. `compact` shows icons only, for the table cell.
 */
export function ReceiptAttach({ proofs, capture, ready, notReadyReason, busy, compact, label }: {
  proofs: ProofRef[];
  /** Absent when receipts cannot be added (admin, or a locked sheet): the attached ones can still be opened. */
  capture?: { reportId: number; lineId?: number; onProofs: (proofs: ProofRef[]) => void };
  ready: boolean;
  notReadyReason: string;
  busy?: boolean;
  compact?: boolean;
  label: string;
}) {
  const [view, setView] = useState<ProofRef | null>(null);
  const [qr, setQr] = useState(false);
  const full = proofs.length >= 10;
  return (
    <span className="receipts receipt-attach">
      {proofs.map((p, i) => (
        <button key={p.id} type="button" className="mini link no-print" title={p.name} aria-label={`${label}: view receipt ${i + 1}`} onClick={() => setView(p)}>
          <Icon name="file" />{compact ? (proofs.length > 1 ? i + 1 : "") : `Receipt ${i + 1}`}
        </button>
      ))}
      {proofs.length > 0 && <span className="print-only">{proofs.length} attached</span>}
      {capture && (
        <button type="button" className="mini no-print" disabled={busy || !ready || full || !capture.lineId} onClick={() => setQr(true)}
          title={full ? "At most 10 receipts per line" : ready ? "Show a QR code: scan it with your phone to photograph the receipt" : notReadyReason} aria-label={`${label}: add receipt with phone`}>
          <Icon name="qr" />{compact ? "" : "Scan receipt"}
        </button>
      )}
      {qr && capture?.lineId && <CaptureDialog title={`Receipt: ${label}`} reportId={capture.reportId} kind="incomes" lineId={capture.lineId} initial={proofs} onProofs={capture.onProofs} onClose={() => setQr(false)} />}
      {view && <ProofPreview proof={view} onClose={() => setView(null)} />}
    </span>
  );
}
