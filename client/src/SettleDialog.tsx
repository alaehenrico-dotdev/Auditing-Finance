import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CaptureQr } from "./CaptureQr";
import { BgIcon, Icon } from "./Icon";
import { Spinner } from "./Loader";
import { useAvailableSlips } from "./hooks/useAvailableSlips";
import { cleanAmount, formatPeso, toCents } from "./lib/money";
import { formatSlip, SLIP_STATE_TEXT, slipState } from "./lib/slips";
import { parseItems } from "./lib/liquidation";
import { loadSettleDraft, saveSettleDraft } from "./lib/settleDraft";
import { PAYOUT_SOURCE_LABEL } from "./lib/labels";
import type { ProofRef } from "./types";

const itemsFromNote = (note: string) => {
  const parsed = parseItems(note).items.map((it) => ({ label: it.label, amount: (it.cents / 100).toFixed(2) }));
  return parsed.length ? parsed : [{ label: "", amount: "" }];
};

/**
 * Asked when an expense is marked Done: the cash advance slip the money was released against, how much sukli came back,
 * and a photo of the receipt, taken with a phone by scanning a QR code (where the money was spent).
 */
export function SettleDialog({ name, amount, busy, reportId, lineId, proofs = [], defaultSlip = "", onCancel, onConfirm, onSaveProgress, savedNote = "", savedRemarks = "", onProofs, payFrom }: {
  name: string;
  reportId: number;
  lineId: number;
  /** What was given to them. */
  amount: string;
  busy?: boolean;
  /** Receipts already attached to this line (kept when a Done line was put back to Pending). */
  proofs?: ProofRef[];
  /** What the encoder already typed in the sheet's Slip # column; offered here so it is not typed twice. */
  defaultSlip?: string;
  onCancel: () => void;
  /** `overspent` is what they spent beyond what was given (0.00 when nothing); the company owes it back. */
  onConfirm: (returned: string, note: string, slip: string, remarks: string, overspent: string, payback?: { source: string; passcode: string }) => void;
  /** Present when this person can record a payout: the cash in the drawer (expected Money Remit, in centavos), so an overspend can be paid back right away. */
  payFrom?: { maxCents: number };
  /** Saves the amount spent so far (not yet Done), so the Pending list shows the remaining balance. */
  onSaveProgress?: (spent: string, note: string, remarks: string) => void;
  /** Remarks saved earlier. */
  savedRemarks?: string;
  /** The items saved earlier ("Fare 50.00 · Food 120.00"), used when nothing was typed on this device. */
  savedNote?: string;
  /** A photo arrived from the phone. */
  onProofs?: (proofs: ProofRef[]) => void;
}) {
  // Picked up where the encoder left off if the dialog was closed before Mark done was pressed.
  const [saved] = useState(() => loadSettleDraft(lineId));
  // The slip chosen on the sheet is the one on the paper handed over: it is shown here, not retyped. Only a line with no slip yet can pick one.
  // A line with none yet takes the lowest unused slip; either way the box is never typed in.
  const { available } = useAvailableSlips();
  const slip = defaultSlip.trim() !== "" ? defaultSlip : available?.list.length ? formatSlip(available.list[0]) : "";
  const [items, setItems] = useState(saved?.items ?? itemsFromNote(savedNote));
  useEffect(() => { saveSettleDraft(lineId, { slip: "", items }); }, [lineId, items]);
  const [remarks, setRemarks] = useState(savedRemarks);
  const [received, setReceived] = useState(proofs.length);
  const touched = true;
  // How an overspend is paid back: later (it waits in "Owed to people"), or now from the drawer or another way.
  const [how, setHow] = useState("LATER");
  const [passcode, setPasscode] = useState("");

  const given = toCents(amount);
  // Liquidation: what they report spending. The sukli is what is left of what they were given.
  const used = items.reduce((n, it) => n + toCents(it.amount), 0);
  const filled = items.filter((it) => it.label.trim() !== "" || toCents(it.amount) !== 0);
  // Saved as the line's note, for example "Fare 50.00 · Food 120.00" (the note holds up to 191 characters).
  const note = filled.map((it) => `${it.label.trim() || "Item"} ${(toCents(it.amount) / 100).toFixed(2)}`).join(" · ");
  const back = Math.max(0, given - used);
  const returned = (back / 100).toFixed(2);
  const over = Math.max(0, used - given);
  const overspent = (over / 100).toFixed(2);
  // The list says whether the slip is really an unused one; if it could not be loaded (offline) the server decides.
  const sState = slipState(slip, available?.set ?? null);
  const slipProblem = sState === "ok" || sState === "unknown" ? (slip.trim() === "" ? "No unused slip left. Generate more on the Slips page." : "") : sState === "empty" ? "No unused slip left. Generate more on the Slips page." : SLIP_STATE_TEXT[sState];
  const problem =
    slipProblem ? slipProblem
    : filled.some((it) => it.label.trim() === "") ? "Give each amount a name, for example Fare."
    : filled.length === 0 || used === 0 ? "Add what was spent, for example Fare - 50."
    : note.length > 191 ? "Too many or too long items to save. Shorten the names."
    : over > 0 && remarks.trim().length < 3 ? "You spent more than was given. Say why in Remarks, so it can be paid back."
    : over > 0 && how === "DRAWER" && over > (payFrom?.maxCents ?? 0) ? "There is not enough cash in the Money Remit for this. Pick another way or pay later."
    : over > 0 && how !== "LATER" && passcode.length === 0 ? "Type the passcode to pay it back now."
    : received < 1 ? "Scan the QR code and take a photo of the receipt."
    : "";

  return createPortal(
    <div className="dialog-back settle-back no-print" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <section className="card dialog dialog-box settle-box" role="dialog" aria-label="Mark done" onClick={(e) => e.stopPropagation()}>
        <h2>Mark done: {name || "this line"}</h2>
        <p className="muted small">Given ₱ {formatPeso(given)}. Liquidate it: the slip, the amount spent and a photo of the receipt.</p>

        <div className="field">
          <span>Cash advance slip number</span>
          <output className="slip-locked" aria-label="Cash advance slip number">{slip || "No unused slip"}</output>
          {slip.trim() !== "" && sState === "ok" && <small className="slip-hint ok">{SLIP_STATE_TEXT.ok}</small>}
        </div>

        <div className="field liq-card">
          <span>Liquidation: what was spent</span>
          <div className="liq-cols" aria-hidden="true"><span>Name</span><span>Amount (₱)</span></div>
          <ul className="liq-items">
            {items.map((it, i) => (
              <li key={i}>
                <input className="liq-label" placeholder="e.g. Fare" maxLength={40} value={it.label} aria-label={`Item ${i + 1} name`}
                  onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <input className="num liq-amt" inputMode="decimal" placeholder="0.00" value={it.amount} aria-label={`Item ${i + 1} amount`}
                  onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, amount: cleanAmount(e.target.value) } : x)))} />
                <button type="button" className="rm" aria-label={`Remove item ${i + 1}`} disabled={items.length === 1 && !it.label && !it.amount}
                  onClick={() => setItems(items.length === 1 ? [{ label: "", amount: "" }] : items.filter((_, j) => j !== i))}><Icon name="x" /></button>
              </li>
            ))}
          </ul>
          <button type="button" className="ghost dark mini liq-add" onClick={() => setItems([...items, { label: "", amount: "" }])}>+ Add item</button>
        </div>
        <dl className="liq-tally" aria-live="polite">
          <div><dt>Given</dt><dd>₱ {formatPeso(given)}</dd></div>
          <div><dt>Spent</dt><dd>₱ {formatPeso(used)}</dd></div>
          {over > 0
            ? <div className="total owed"><dt>To be paid back to you</dt><dd>₱ {formatPeso(over)}</dd></div>
            : <div className="total"><dt>Sukli to return</dt><dd>₱ {formatPeso(back)}</dd></div>}
        </dl>
        {over > 0 && payFrom && (
          <div className="field">
            <span>Pay back the ₱ {formatPeso(over)} from</span>
            <select value={how} onChange={(e) => setHow(e.target.value)} aria-label="Pay back from">
              <option value="LATER">Later (it waits in Owed to people)</option>
              {Object.entries(PAYOUT_SOURCE_LABEL).map(([id, label]) => <option key={id} value={id} disabled={id === "DRAWER" && payFrom.maxCents < over}>{id === "DRAWER" ? "Now: " : "Now, recorded only: "}{label}</option>)}
            </select>
            <small className="muted">{how === "DRAWER" ? "Taken off this sheet's expected Money Remit." : how === "LATER" ? "Nothing moves now." : "Only recorded; no cash comes off the sheet."}</small>
            {how !== "LATER" && <input type="password" placeholder="Passcode" autoComplete="off" value={passcode} onChange={(e) => setPasscode(e.target.value)} aria-label="Passcode" />}
          </div>
        )}

        <div className="field">
          <span>{over > 0 ? "Remarks (required: why more was spent)" : "Remarks (optional)"}</span>
          <input maxLength={191} value={remarks} onChange={(e) => setRemarks(e.target.value)} aria-label="Remarks" />
        </div>

        <div className="field">
          <span>Receipt photo</span>
          <small className="muted">No official receipt? Print a no-receipt form from the Forms tab, have it filled in and signed, and photograph that instead.</small>
          <CaptureQr reportId={reportId} kind="expenses" lineId={lineId} initial={proofs} onProofs={(p) => { setReceived(p.length); onProofs?.(p); }} />
        </div>

        {problem && (touched || filled.length > 0) ? <p className="form-error">{problem}</p> : null}
        <div className="review-actions">
          <button disabled={busy || !!problem} aria-busy={busy} onClick={() => onConfirm(returned, note, slip.trim(), remarks.trim(), overspent, over > 0 && how !== "LATER" ? { source: how, passcode } : undefined)}><BgIcon name="check" size={44} />{busy ? <Spinner /> : <Icon name="check" />}Mark done</button>
          {onSaveProgress && <button className="ghost dark" disabled={busy || used > given} onClick={() => onSaveProgress((used / 100).toFixed(2), note, remarks.trim())}>Save progress</button>}
          <button className="ghost dark" onClick={onCancel}><Icon name="x" />Cancel</button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
