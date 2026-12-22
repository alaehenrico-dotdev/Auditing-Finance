import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import { api } from "./api";
import { useDialog } from "./Dialogs";
import { BgIcon, Icon } from "./Icon";
import { Spinner } from "./Loader";
import { ProofPreview, ProofThumb } from "./ProofPreview";
import type { ProofRef } from "./types";

/** The address the phone opens. In production this is the site itself; VITE_PUBLIC_URL overrides it (for a test on the local network). */
const base = () => (import.meta.env.VITE_PUBLIC_URL as string | undefined)?.replace(/\/$/, "") || window.location.origin;
const POLL_MS = 2500;

type Kind = "expenses" | "incomes";

/**
 * A QR code that opens a camera page on a phone for exactly one line. The phone needs no login: the link carries a
 * random token that expires after 15 minutes. While it is showing, this panel checks the line every 2.5 seconds and
 * lists the photos as they arrive.
 */
export function CaptureQr({ reportId, kind, lineId, initial = [], onProofs }: {
  reportId: number;
  kind: Kind;
  lineId: number;
  /** Receipts the line already has. */
  initial?: ProofRef[];
  /** Called whenever the line's receipts change (a photo arrived). */
  onProofs?: (proofs: ProofRef[]) => void;
}) {
  const [qr, setQr] = useState("");
  const [expires, setExpires] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState("");
  const [proofs, setProofs] = useState<ProofRef[]>(initial);
  const started = useRef(false);
  const [view, setView] = useState<ProofRef | null>(null);
  const [uploading, setUploading] = useState(false);
  const [upError, setUpError] = useState("");
  const pick = useRef<HTMLInputElement>(null);
  const dialog = useDialog();

  const make = useCallback(async () => {
    setError("");
    try {
      const { token, expiresAt } = await api.captureLink(reportId, kind, lineId);
      setQr(await QRCode.toDataURL(`${base()}/m/upload/${token}`, { margin: 1, width: 360, errorCorrectionLevel: "M" }));
      setExpires(new Date(expiresAt).getTime());
    } catch (e) {
      setQr("");
      setExpires(0);
      setError(e instanceof Error ? e.message : "Could not make the QR code.");
    }
  }, [reportId, kind, lineId]);

  useEffect(() => {
    if (started.current) return; // StrictMode runs effects twice in development; one link is enough
    started.current = true;
    void make();
  }, [make]);

  const live = qr !== "" && expires > now;
  useEffect(() => {
    if (!qr) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [qr]);

  const known = useRef(initial.length);
  // Held in a ref so the check below keeps its 2.5-second rhythm instead of restarting on every render.
  const notify = useRef(onProofs);
  notify.current = onProofs;
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const { proofs: now } = await api.lineProofs(reportId, kind, lineId);
        if (stop) return;
        if (now.length !== known.current) { known.current = now.length; setProofs(now); notify.current?.(now); }
      } catch { /* a missed check is fine, the next one runs in 2.5 seconds */ }
    };
    void tick(); // once even without a QR code: the caller may not know which receipts the line already has
    const t = live ? setInterval(tick, POLL_MS) : undefined;
    return () => { stop = true; clearInterval(t); };
  }, [live, reportId, kind, lineId]);

  const remove = async (p: ProofRef) => {
    const go = await dialog.confirm({ title: "Remove this photo?", message: "It is taken off this receipt. The file is kept on record and the removal is logged.", confirmLabel: "Remove", icon: "x" });
    if (!go) return;
    try {
      const { proofs: next } = await api.removeProof(reportId, kind, lineId, p.id);
      known.current = next.length;
      setProofs(next);
      notify.current?.(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove the photo.");
    }
  };

  /** Receipts the encoder already has on this computer: sent straight to the line, no phone needed. */
  const upload = async (list: FileList | null) => {
    const files = Array.from(list ?? []);
    if (pick.current) pick.current.value = "";
    if (files.length === 0) return;
    setUploading(true);
    setUpError("");
    try {
      const { proofs: next } = await api.uploadProofs(reportId, kind, lineId, files);
      known.current = next.length;
      setProofs(next);
      notify.current?.(next);
    } catch (e) {
      setUpError(e instanceof Error ? e.message : "Could not upload the file.");
    } finally {
      setUploading(false);
    }
  };

  const left = Math.max(0, Math.round((expires - now) / 1000));
  const local = /^(localhost|127\.|\[::1\])/.test(new URL(base()).hostname);

  return (
    <div className="capture-wrap">
    <div className="capture">
      <div className="capture-qr">
        {live ? <img src={qr} alt="QR code. Scan it with your phone to take a photo of the receipt." width={180} height={180} />
          : <div className="capture-off">{error ? <Icon name="x" size={22} /> : qr ? "QR expired" : <><Spinner />Making QR…</>}</div>}
      </div>
      <div className="capture-side">
        <strong>Scan with your phone</strong>
        <small className="muted">Open the camera, scan, then take a photo of the receipt. It appears here by itself.</small>
        {live && <small className="muted">The QR works for {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")} more.</small>}
        {error && <small className="form-error" role="alert">{error}</small>}
        {(!live && (qr !== "" || error !== "")) && <button type="button" className="mini" onClick={() => void make()}><Icon name="refresh" />New QR</button>}
        {live && local && <small className="form-error">This address is only on this computer, so a phone cannot open it.</small>}
      </div>
    </div>
    <div className="capture-upload">
      <input ref={pick} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple hidden onChange={(e) => void upload(e.target.files)} aria-label="Choose receipt files from this computer" />
      <button type="button" className="mini capture-up" disabled={uploading || proofs.length >= 10} onClick={() => pick.current?.click()}><BgIcon name="upload" size={44} />{uploading ? <Spinner /> : <Icon name="upload" />}Upload from this computer</button>
      {upError && <small className="form-error" role="alert">{upError}</small>}
      <small className="muted">Already have the receipt as a file? JPG, PNG, WebP or PDF, up to 5 MB each.</small>
    </div>
    <div className="capture-got">
      <strong>{proofs.length === 0 ? "No receipt yet." : `${proofs.length} receipt${proofs.length === 1 ? "" : "s"} received.`}</strong>
      {proofs.length > 0 && <div className="capture-thumbs">{proofs.map((p) => <ProofThumb key={p.id} proof={p} onOpen={() => setView(p)} onRemove={() => void remove(p)} />)}</div>}
    </div>
    {view && <ProofPreview proof={view} onClose={() => setView(null)} />}
    </div>
  );
}

/** The QR in its own small dialog (Pumasok na Pera lines). */
export function CaptureDialog({ title, reportId, kind, lineId, initial, onProofs, onClose }: {
  title: string;
  reportId: number;
  kind: Kind;
  lineId: number;
  initial?: ProofRef[];
  onProofs?: (proofs: ProofRef[]) => void;
  onClose: () => void;
}) {
  return createPortal(
    <div className="dialog-back no-print" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="card dialog dialog-box capture-box" role="dialog" aria-label="Capture receipt with phone" onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        <CaptureQr reportId={reportId} kind={kind} lineId={lineId} initial={initial} onProofs={onProofs} />
        <div className="review-actions"><button onClick={onClose}><Icon name="check" />Done</button></div>
      </section>
    </div>,
    document.body,
  );
}
