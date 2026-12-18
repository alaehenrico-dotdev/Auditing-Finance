import { useEffect, useState, type FormEvent } from "react";
import { Icon } from "./Icon";
import { Spinner } from "./Loader";
import { formatPeso, toCents } from "./lib/money";

interface Props {
  /** "withdraw" takes cash out; "void" cancels an earlier withdrawal. */
  mode: "withdraw" | "void";
  /** The most that can be withdrawn (the expected Money Remit), in centavos. */
  maxCents?: number;
  /** What is being cancelled, shown in void mode. */
  summary?: string;
  /** Paying back an expense the person overspent: the amount and reason start filled in, and the most is what is still owed. */
  payback?: { name: string; balanceCents: number };
  /** Resolves to an error message to show, or null when it worked. */
  onSubmit: (v: { amount: string; reason: string; passcode: string }) => Promise<string | null>;
  onClose: () => void;
}

/** Asks for the amount (withdraw only), the reason and the shared passcode. Wrong passcode or refusal shows inline and keeps what was typed. */
export function WithdrawDialog({ mode, maxCents = 0, summary, payback, onSubmit, onClose }: Props) {
  const cap = payback ? Math.min(maxCents, payback.balanceCents) : maxCents;
  const [amount, setAmount] = useState(payback ? (cap / 100).toFixed(2) : "");
  const [reason, setReason] = useState(payback ? `Reimbursement: ${payback.name}`.slice(0, 191) : "");
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isVoid = mode === "void";
  const over = !isVoid && toCents(amount) > cap;
  const ready = (isVoid || toCents(amount) > 0) && !over && reason.trim().length >= 3 && passcode.length > 0 && !busy;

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
    const problem = await onSubmit({ amount, reason: reason.trim(), passcode });
    setBusy(false);
    if (problem) {
      setError(problem);
      setPasscode("");
    } else {
      onClose();
    }
  };

  return (
    <div className="dialog-back dialog-top no-print" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <form className="card dialog dialog-box" role="dialog" aria-modal="true" aria-label={isVoid ? "Cancel withdrawal" : "Withdraw"} onSubmit={submit}>
        <div className="dialog-head">
          <span className="dialog-ico"><Icon name={isVoid ? "undo" : "wallet"} size={18} /></span>
          <h2>{isVoid ? "Cancel this withdrawal?" : payback ? `Pay back: ${payback.name}` : "Withdraw from Money Remit"}</h2>
        </div>
        {isVoid
          ? <p className="muted">{summary} The amount goes back into the expected Money Remit. The record stays, marked cancelled.</p>
          : payback
            ? <p className="muted">Still owed: <strong>₱ {formatPeso(payback.balanceCents)}</strong>. The cash is taken off this sheet's expected Money Remit and recorded against that expense, with your name.</p>
            : <p className="muted">Available to withdraw: <strong>₱ {formatPeso(maxCents)}</strong>. The amount is taken off the expected Money Remit and recorded with your name.</p>}
        {!isVoid && (
          <label className="field">
            <span>Amount (₱)</span>
            <input className="num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus autoComplete="off" />
          </label>
        )}
        {over && <p className="form-error">{payback ? "That is more than is still owed, or than the cash available." : "That is more than the expected Money Remit."}</p>}
        <label className="field">
          <span>{isVoid ? "Why is it cancelled?" : "What is it for?"}</span>
          <input value={reason} maxLength={191} onChange={(e) => setReason(e.target.value)} autoFocus={isVoid} autoComplete="off" />
        </label>
        <label className="field">
          <span>Passcode</span>
          <input type="password" value={passcode} onChange={(e) => setPasscode(e.target.value)} autoComplete="off" />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="ghost dark" disabled={busy} onClick={onClose}>Cancel</button>
          <button className={isVoid ? "danger solid" : ""} disabled={!ready} aria-busy={busy}>
            {busy ? <Spinner /> : <Icon name={isVoid ? "undo" : "wallet"} />}{isVoid ? "Cancel withdrawal" : payback ? "Pay back" : "Withdraw"}
          </button>
        </div>
      </form>
    </div>
  );
}
