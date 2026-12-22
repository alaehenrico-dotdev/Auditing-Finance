import { cleanAmount, formatPeso, toCents } from "./lib/money";
import { longDate } from "./lib/dates";
import type { StartMode } from "./lib/sheetFields";
import type { StartingChoice, StartingFrom } from "./types";

const money = (a: string) => `₱ ${formatPeso(toCents(a))}`;

interface Props {
  mode: StartMode;
  from: StartingFrom | null;
  /** The figure shown for a carried or provisional start; the typed one for Manual and Open. */
  allowance: string;
  note: string;
  disabled: boolean;
  onChoose: (c: StartingChoice | null) => void;
  onAllowance: (v: string) => void;
  onNote: (v: string) => void;
  onEnter: () => void;
}

/** The body of the Starting cash slip: carried, waiting for a choice, provisional, typed, or the first sheet's opening cash. */
export function StartingCashChoice({ mode, from, allowance, note, disabled, onChoose, onAllowance, onNote, onEnter }: Props) {
  const when = from ? longDate(from.date) : "";
  // A locked sheet with no choice on it (older sheets) just shows its figure.
  if (mode === "CHOOSE" && disabled) return <div className="req-line"><span>Amount ₱</span><strong className="start-amount">{money(allowance)}</strong></div>;
  if (mode === "CARRIED") {
    return (
      <>
        <div className="req-line"><span>Amount ₱</span><strong className="start-amount">{money(allowance)}</strong></div>
        <p className="muted small">The cash the admin received for {when}.</p>
        {!disabled && <button type="button" className="ghost dark mini no-print" onClick={() => onChoose(null)}>Change</button>}
      </>
    );
  }
  if (mode === "CHOOSE" && from) {
    return (
      <>
        <p className="muted small">{from.approved ? `The sheet for ${when} was approved with ${money(from.amount)} received.` : `The sheet for ${when} is not approved yet. Its Money Remit is ${money(from.amount)}.`}</p>
        {toCents(from.amount) < 0 && <p className="muted small">That is below zero, so it cannot be a starting cash. Enter the cash you are starting with.</p>}
        <div className="start-choice no-print">
          <button type="button" className="ghost dark" disabled={disabled || toCents(from.amount) < 0} onClick={() => onChoose("PREVIOUS")}>Use previous remit ({money(from.amount)})</button>
          <button type="button" className="ghost dark" disabled={disabled} onClick={() => onChoose("MANUAL")}>Enter a new starting cash</button>
        </div>
      </>
    );
  }
  if (mode === "PROVISIONAL") {
    return (
      <>
        <div className="req-line"><span>Amount ₱</span><strong className="start-amount">{money(allowance)}</strong></div>
        <p className="muted small">Provisional: the sheet for {when} is not approved yet. This changes to the cash the admin receives once it is approved.</p>
        {!disabled && <button type="button" className="ghost dark mini no-print" onClick={() => onChoose(null)}>Change</button>}
      </>
    );
  }
  return (
    <>
      <label className="req-line"><span>{mode === "MANUAL" ? "Starting cash ₱" : "Opening cash ₱"}</span><input className="num" inputMode="decimal" placeholder="0.00" value={allowance} disabled={disabled} onChange={(e) => onAllowance(cleanAmount(e.target.value))} aria-label="Opening cash" onKeyDown={(e) => { if (e.key === "Enter" && mode === "OPEN") { e.preventDefault(); onEnter(); } }} /></label>
      {mode === "MANUAL" && (
        <>
          <label className="req-line"><span>Why</span><input maxLength={191} placeholder="Why it differs from the previous sheet" value={note} disabled={disabled} onChange={(e) => onNote(e.target.value)} aria-label="Why the starting cash is different" /></label>
          {from && <p className="muted small">The sheet for {when} {from.approved ? "ended with" : "has a Money Remit of"} {money(from.amount)}. The admin will see that you typed a different figure.</p>}
          {!disabled && from && toCents(from.amount) >= 0 && <button type="button" className="ghost dark mini no-print" onClick={() => onChoose("PREVIOUS")}>Use the previous remit instead</button>}
        </>
      )}
    </>
  );
}
