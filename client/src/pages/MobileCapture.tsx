import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import "../capture.css";
import { LIMIT_MS, retryingGet, timedFetch } from "../lib/http";
import { PageLoader, Spinner } from "../Loader";

interface Info { kind: "expense" | "sale"; name: string; amount: string; slip: string; expiresAt: string; sent: number; remaining: number; closed: string | null }

const MAX_SIDE = 1600;

/**
 * Shrinks a phone photo (often 4 to 8 MB) to at most 1600 px on its longest side. WebP first (about a third smaller than JPEG
 * and just as readable for receipts); some browsers cannot make WebP and quietly return PNG, so that falls back to JPEG.
 * The original is sent as it is if nothing smaller can be made. The server tidies every photo again before keeping it.
 */
async function shrink(file: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const toBlob = (type: string, q: number) => new Promise<Blob | null>((r) => c.toBlob(r, type, q));
    let blob = await toBlob("image/webp", 0.8);
    let name = "receipt.webp";
    if (!blob || blob.type !== "image/webp") { blob = await toBlob("image/jpeg", 0.85); name = "receipt.jpg"; }
    return blob && blob.size < file.size ? new File([blob], name, { type: blob.type }) : file;
  } catch {
    return file;
  }
}

/** The page a phone opens from the QR code. No login: the token in the address is the only thing it needs. */
export function MobileCapture() {
  const { token = "" } = useParams();
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = "Receipt photo";
    retryingGet(`/api/capture/${encodeURIComponent(token)}`, {})
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? "This link is not valid."); setInfo(j as Info); })
      .catch((e) => setError(e instanceof Error ? e.message : "Cannot reach the server."));
  }, [token]);
  useEffect(() => () => thumbs.forEach((u) => URL.revokeObjectURL(u)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const sendAll = async (files: File[]) => { for (const f of files) { if (!(await send(f))) break; } };
  const send = async (raw: File): Promise<boolean> => {
    setBusy(true);
    setError("");
    try {
      const file = await shrink(raw);
      const form = new FormData();
      form.append("proofs", file);
      const r = await timedFetch(`/api/capture/${encodeURIComponent(token)}`, { method: "POST", body: form }, LIMIT_MS.file);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "The photo could not be sent.");
      setThumbs((t) => [...t, URL.createObjectURL(file)]);
      setInfo((i) => (i ? { ...i, sent: j.sent, remaining: j.remaining } : i));
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "The photo could not be sent. Check the connection and try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!info) return <main className="cap"><div className="cap-card">{error || <PageLoader />}</div></main>;
  const can = !info.closed && info.remaining > 0;
  return (
    <main className="cap">
      <section className="cap-card">
        <img className="cap-logo" src="/alaeh-logo.png" alt="" />
        <h1>Receipt photo</h1>
        <p className="cap-line"><strong>{info.name || "(no name)"}</strong><span>₱ {Number(info.amount).toLocaleString("en-PH", { minimumFractionDigits: 2 })}</span></p>
        {info.slip && <span className="cap-slip">{info.slip}</span>}
        <small>{info.kind === "expense" ? "Nagastos slip" : "Pumasok na Pera"}</small>
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void send(f); }} />
        <input ref={gallery} type="file" accept="image/*" multiple hidden onChange={(e) => { const f = Array.from(e.target.files ?? []).slice(0, Math.max(0, info.remaining)); e.target.value = ""; if (f.length) void sendAll(f); }} />
        <button className="cap-btn" disabled={busy || !can} onClick={() => camera.current?.click()}>
          {busy ? <><Spinner />Sending…</> : info.sent > 0 || thumbs.length > 0 ? "Take another photo" : "Take photo"}
        </button>
        <button className="cap-btn cap-alt" disabled={busy || !can} onClick={() => gallery.current?.click()}>Upload photo</button>
        {info.closed && <p className="cap-err">{info.closed}</p>}
        {!info.closed && info.remaining === 0 && <p className="cap-note">That is the most photos this receipt can take.</p>}
        {error && <p className="cap-err" role="alert">{error}</p>}
        {thumbs.length > 0 && (
          <>
            <p className="cap-note">{thumbs.length} photo{thumbs.length === 1 ? "" : "s"} sent. {thumbs.length === 1 ? "It" : "They"} now show on the computer.</p>
            <div className="cap-thumbs">{thumbs.filter((u) => u.startsWith("blob:")).map((u) => <img key={u} src={u} alt="" />)}</div>
          </>
        )}
      </section>
    </main>
  );
}
