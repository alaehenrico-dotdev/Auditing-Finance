import { useEffect, useState, type FormEvent } from "react";
import { Icon } from "./Icon";
import { Spinner } from "./Loader";
import { newRequestKey } from "./lib/http";
import { toCents } from "./lib/money";

export type CashInInput = { name: string; note: string; amount: string; passcode: string; requestKey: string };

interface Props {
  /** Resolves to an error message to show, or null when it worked. */
  onSubmit: (v: CashInInput) => Promise<string | null>;
  onClose: () => void;
}

/** Admin only: adds cash (a float or top-up, not a sale) to a published sheet. It raises the expected Money Remit. */
export function CashInDialog({ onSubmit, onClose }: Props) {
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState("");
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // One per opened dialog: pressing the button again after a lost reply is recognised as the same deposit.
  const [requestKey] = useState(newRequestKey);
  const ready = name.trim().length >= 2 && toCents(amount) > 0 && passcode.length > 0 && !busy;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError("");
    const problem = await onSubmit({ name: name.trim(), note: note.trim(), amount, passcode, requestKey });
    setBusy(false);
    if (problem) { setError(problem); setPasscode(""); } else onClose();
  };

  return (
    <div className="dialog-back dialog-top no-print" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <form className="card dialog dialog-box" role="dialog" aria-modal="true" aria-label="Deposit" onSubmit={submit}>
        <div className="dialog-head">
          <span className="dialog-ico"><Icon name="cashin" size={18} /></span>
          <h2>Add deposit</h2>
        </div>
        <p className="muted">A float or top-up, not a sale. It is added to the expected Money Remit (or, on an approved sheet, to the cash received) and recorded with your name.</p>
        <label className="field">
          <span>From</span>
          <input value={name} maxLength={191} placeholder="e.g. Admin float" onChange={(e) => setName(e.target.value)} autoFocus autoComplete="off" />
        </label>
        <label className="field">
          <span>Amount (₱)</span>
          <input className="num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} autoComplete="off" />
        </label>
        <label className="field">
          <span>Note (optional)</span>
          <input value={note} maxLength={191} onChange={(e) => setNote(e.target.value)} autoComplete="off" />
        </label>
        <label className="field">
          <span>Passcode</span>
          <input type="password" value={passcode} onChange={(e) => setPasscode(e.target.value)} autoComplete="off" />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="ghost dark" disabled={busy} onClick={onClose}>Cancel</button>
          <button disabled={!ready} aria-busy={busy}>{busy ? <Spinner /> : <Icon name="cashin" />}Add deposit</button>
        </div>
      </form>
    </div>
  );
}
