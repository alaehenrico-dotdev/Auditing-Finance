import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { SlipInput } from "./SlipInput";
import { useAvailableSlips } from "./hooks/useAvailableSlips";
import { cleanAmount, formatPeso, toCents } from "./lib/money";
import { SLIP_STATE_TEXT, slipState } from "./lib/slips";

const MAX_FILES = 2;
const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * Asked when an expense is marked Done: the approval slip the money was released against, how much sukli came back,
 * and a photo or PDF of the receipt (where the money was spent). Nothing returned needs a note.
 */
export function SettleDialog({ name, amount, busy, proofCount = 0, defaultSlip = "", onCancel, onConfirm }: {
  name: string;
  /** What was given to them. */
  amount: string;
  busy?: boolean;
  /** Receipts already attached to this line (kept when a Done line was put back to Pending). */
  proofCount?: number;
  /** What the encoder already typed in the sheet's Slip # column; offered here so it is not typed twice. */
  defaultSlip?: string;
  onCancel: () => void;
  onConfirm: (returned: string, note: string, slip: string, files: File[]) => void;
}) {
  const [returned, setReturned] = useState("");
  const [note, setNote] = useState("");
  const [slip, setSlip] = useState(defaultSlip);
  const [files, setFiles] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  const [fileError, setFileError] = useState("");
  const [touched, setTouched] = useState(false);
  const { available } = useAvailableSlips();

  // Only an image the browser itself reports gets a thumbnail, and only a blob: URL made here is ever used as its source.
  const previews = useMemo(() => files.map((f) => (["image/jpeg", "image/png", "image/webp"].includes(f.type) ? URL.createObjectURL(f) : null)), [files]);
  useEffect(() => () => previews.forEach((u) => u && URL.revokeObjectURL(u)), [previews]);

  const given = toCents(amount);
  const back = toCents(returned);
  // The list says whether the slip is really an unused one; if it could not be loaded (offline) the server decides.
  const sState = slipState(slip, available?.set ?? null);
  const slipProblem = sState === "ok" || sState === "unknown" ? (slip.trim() === "" ? "Enter the number printed on the approval slip." : "") : sState === "empty" ? "Enter the number printed on the approval slip." : SLIP_STATE_TEXT[sState];
  const problem =
    slipProblem ? slipProblem
    : back > given ? "They cannot return more than they were given."
    : back === 0 && note.trim().length < 3 ? "Nothing returned: please add a note saying why."
    : files.length + proofCount < 1 ? "Attach a photo or PDF of the receipt."
    : "";

  const addFiles = (picked: FileList | null) => {
    if (!picked) return;
    const next = [...files];
    let err = "";
    for (const f of Array.from(picked)) {
      if (next.length + proofCount >= MAX_FILES) { err = `At most ${MAX_FILES} receipts.`; break; }
      if (!ACCEPT.split(",").includes(f.type)) { err = `${f.name} is not a JPG, PNG, WebP or PDF.`; continue; }
      if (f.size > MAX_BYTES) { err = `${f.name} is over 5 MB.`; continue; }
      next.push(f);
    }
    setFileError(err);
    setFiles(next);
  };

  return createPortal(
    <div className="dialog-back settle-back no-print" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <section className="card dialog dialog-box settle-box" role="dialog" aria-label="Mark done" onClick={(e) => e.stopPropagation()}>
        <h2>Mark done: {name || "this line"}</h2>
        <p className="muted small">Given ₱ {formatPeso(given)}. Enter the slip, the sukli and the receipt.</p>

        <div className="field">
          <span>Approval slip number</span>
          <SlipInput value={slip} onChange={setSlip} available={available} label="Approval slip number" autoFocus onBlur={() => setTouched(true)} />
          {slip.trim() !== "" && sState === "ok" && <small className="slip-hint ok">{SLIP_STATE_TEXT.ok}</small>}
        </div>

        <label className="field">
          <span>Sukli returned (₱)</span>
          <input className="num" inputMode="decimal" placeholder="0.00" value={returned} onChange={(e) => setReturned(cleanAmount(e.target.value))} aria-label="Sukli returned" />
        </label>
        <label className="field">
          <span>Note {back === 0 ? "(required: nothing returned)" : "(optional)"}</span>
          <input value={note} maxLength={191} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
        </label>

        <div className="field">
          <span>Receipt (up to {MAX_FILES} files, 5 MB each){proofCount > 0 ? `. ${proofCount} already attached` : ""}</span>
          <label className={`dropzone${over ? " over" : ""}${files.length + proofCount >= MAX_FILES ? " full" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); if (files.length + proofCount < MAX_FILES) addFiles(e.dataTransfer.files); }}>
            <input type="file" accept={ACCEPT} multiple capture="environment" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} aria-label="Receipt files" disabled={files.length + proofCount >= MAX_FILES} />
            <Icon name="upload" size={22} />
            <strong>{files.length + proofCount >= MAX_FILES ? "Receipt limit reached" : files.length > 0 ? "Add another receipt" : "Choose or drop receipt"}</strong>
            <small>Photo or PDF</small>
          </label>
          {files.length > 0 && (
            <ul className="proof-list">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`}>
                  {previews[i]?.startsWith("blob:") ? <img src={previews[i]!} alt="" /> : <Icon name="file" />}
                  <span>{f.name} <em>{kb(f.size)}</em></span>
                  <button type="button" className="rm" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}><Icon name="x" /></button>
                </li>
              ))}
            </ul>
          )}
          {fileError && <p className="form-error">{fileError}</p>}
        </div>

        {problem && (touched || returned !== "" || note !== "" || files.length > 0) ? <p className="form-error">{problem}</p> : null}
        <div className="review-actions">
          <button disabled={busy || !!problem} onClick={() => onConfirm(returned || "0", note.trim(), slip.trim(), files)}><Icon name="check" />Mark done</button>
          <button className="ghost dark" onClick={onCancel}><Icon name="x" />Cancel</button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
