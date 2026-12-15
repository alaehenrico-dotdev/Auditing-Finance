import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CaptureQr } from "./CaptureQr";
import { BgIcon, Icon } from "./Icon";
import type { ProofRef } from "./types";
import { Spinner } from "./Loader";
import { cleanAmount, formatPeso, toCents } from "./lib/money";

/**
 * Mark done for a sale sent out with an estimate: the money that actually came back with the slip. A short or over amount
 * needs a reason. Only after this does the sale count in Total Benta, Cash Benta and Money Remit.
 */
export function IncomeDoneDialog({ name, estimated, confirmOnly, reportId, lineId, proofs, onProofs, onClose, onConfirm }: {
  name: string; estimated: string; /** A sale with no estimate: its amount (already counted) is only confirmed, not changed. */ confirmOnly?: string; reportId: number; lineId: number; proofs: ProofRef[]; onProofs: (p: ProofRef[]) => void;
  onClose: () => void; onConfirm: (amount: string, note: string) => Promise<void>;
}) {
  const [amount, setAmount] = useState(confirmOnly ?? estimated);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const gap = confirmOnly ? 0 : toCents(amount) - toCents(estimated);
  const problem = toCents(amount) <= 0 ? "Enter the money that came back with the slip." : gap !== 0 && note.trim().length < 3 ? `The money is ${gap < 0 ? "short" : "over"} by ₱ ${formatPeso(Math.abs(gap))}. Say why.` : "";
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);

  const save = async () => {
    setBusy(true);
    try { await onConfirm(amount, gap === 0 ? "" : note.trim()); } finally { setBusy(false); }
  };
  return createPortal(
    <div className="dialog-back dialog-top no-print" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="card dialog dialog-box" role="dialog" aria-modal="true" aria-label="Mark done">
        <div className="dialog-head"><span className="dialog-ico"><Icon name="check" size={18} /></span><h2>Mark done: {name || "this sale"}</h2></div>
        <p className="dialog-msg">{confirmOnly ? `Amount ₱ ${formatPeso(toCents(confirmOnly))} is already counted. Confirming it locks this sale; attach the receipt first if you have it.` : `Estimated ₱ ${formatPeso(toCents(estimated))}. Count the money that came back with the slip.`}</p>
        <label className="field"><span>Money received ₱</span><input className="num" autoFocus readOnly={!!confirmOnly} inputMode="decimal" value={amount} onChange={(e) => setAmount(cleanAmount(e.target.value))} onKeyDown={(e) => { if (e.key === "Enter" && !problem && !busy) void save(); }} /></label>
        {gap !== 0 && toCents(amount) > 0 && (
          <label className="field"><span>{gap < 0 ? "Short" : "Over"} by ₱ {formatPeso(Math.abs(gap))}: why?</span><input value={note} maxLength={191} onChange={(e) => setNote(e.target.value)} placeholder="Reason (required)" /></label>
        )}
        <div className="field">
          <span>Receipt photo</span>
          <CaptureQr reportId={reportId} kind="incomes" lineId={lineId} initial={proofs} onProofs={onProofs} />
        </div>
        {problem && <p className="form-error" role="alert">{problem}</p>}
        <div className="dialog-actions">
          <button className="ghost dark" onClick={onClose}>Cancel</button>
          <button disabled={busy || !!problem} aria-busy={busy} onClick={() => void save()}><BgIcon name="check" size={44} />{busy ? <Spinner /> : <Icon name="check" />}Mark done</button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
