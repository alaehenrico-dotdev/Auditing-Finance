import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fetchProof } from "./api";
import { Icon } from "./Icon";
import type { ProofRef } from "./types";
import { Spinner } from "./Loader";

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
            : !url ? <p className="muted"><Spinner size={14} /> Loading…</p>
            : isPdf ? <iframe src={url} title={proof.name} />
            : <img src={url} alt={proof.name} />}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export const stamp = (iso: string) => new Date(iso).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** A small preview of one received receipt with the time it arrived. Click it to see it full size; the X takes it off the line. */
export function ProofThumb({ proof, onOpen, onRemove }: { proof: ProofRef; onOpen: () => void; onRemove?: () => void }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!proof.mime.startsWith("image/")) return;
    let made = "";
    let gone = false;
    fetchProof(proof.id).then((b) => { if (!gone) { made = URL.createObjectURL(b); setUrl(made); } }).catch(() => undefined);
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [proof.id, proof.mime]);
  return (
    <div className="capture-thumb">
      <button type="button" className="capture-thumb-pic" onClick={onOpen} title={proof.name} aria-label={`View receipt ${proof.name}`}>
        {url ? <img src={url} alt="" /> : <Icon name="file" size={22} />}
      </button>
      <time dateTime={proof.at}>{stamp(proof.at)}</time>
      {onRemove && <button type="button" className="capture-thumb-x" onClick={onRemove} aria-label={`Remove receipt ${proof.name}`} title="Remove this photo"><Icon name="x" size={12} /></button>}
    </div>
  );
}

/** Every receipt of a line in one dialog: a picture each with the time it arrived. Click one to see it full size. */
export function ProofGallery({ proofs, title = "Receipts", onClose }: { proofs: ProofRef[]; title?: string; onClose: () => void }) {
  const [view, setView] = useState<ProofRef | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !view) close.current(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [view]);
  return createPortal(
    <div className="dialog-back no-print" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog-box proof-gallery" role="dialog" aria-modal="true" aria-label={title}>
        <div className="dialog-head">
          <h2>{title} <small className="muted">({proofs.length})</small></h2>
          <button type="button" className="mini" onClick={onClose}>Close</button>
        </div>
        <div className="capture-thumbs">{proofs.map((p) => <ProofThumb key={p.id} proof={p} onOpen={() => setView(p)} />)}</div>
      </div>
      {view && <ProofPreview proof={view} onClose={() => setView(null)} />}
    </div>,
    document.body,
  );
}
