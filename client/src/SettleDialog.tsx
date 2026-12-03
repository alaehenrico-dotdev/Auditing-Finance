import { useState } from "react";
import { Icon } from "./Icon";
import { cleanAmount, formatPeso, toCents } from "./lib/money";

/**
 * Asked when an expense is marked Done: how much sukli (change) did the person give back?
 * Nothing returned is allowed, but it needs a note so the admin can see why.
 */
export function SettleDialog({ name, amount, busy, onCancel, onConfirm }: {
  name: string;
  /** What was given to them. */
  amount: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (returned: string, note: string) => void;
}) {
  const [returned, setReturned] = useState("");
  const [note, setNote] = useState("");
  const given = toCents(amount);
  const back = toCents(returned);
  const problem =
    back > given ? "They cannot return more than they were given."
    : back === 0 && note.trim().length < 3 ? "Nothing returned: please add a note saying why."
    : "";

  return (
    <div className="drawer-back center no-print" onClick={onCancel}>
      <section className="card dialog" role="dialog" aria-label="Mark done" onClick={(e) => e.stopPropagation()}>
        <h2>Mark done: {name || "this line"}</h2>
        <p className="muted small">Given ₱ {formatPeso(given)}. How much sukli did they return?</p>
        <label className="field">
          <span>Sukli returned (₱)</span>
          <input className="num" autoFocus inputMode="decimal" placeholder="0.00" value={returned} onChange={(e) => setReturned(cleanAmount(e.target.value))} aria-label="Sukli returned" />
        </label>
        <label className="field">
          <span>Note {back === 0 ? "(required: nothing returned)" : "(optional)"}</span>
          <input value={note} maxLength={191} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
        </label>
        {problem && returned !== "" || (problem && note !== "") ? <p className="form-error">{problem}</p> : null}
        <div className="review-actions">
          <button disabled={busy || !!problem} onClick={() => onConfirm(returned || "0", note.trim())}><Icon name="check" />Mark done</button>
          <button className="ghost dark" onClick={onCancel}><Icon name="x" />Cancel</button>
        </div>
      </section>
    </div>
  );
}
