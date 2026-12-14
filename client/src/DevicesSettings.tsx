import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { useAuth } from "./auth";
import { Icon } from "./Icon";
import { Spinner } from "./Loader";
import { useDialog } from "./Dialogs";
import { useToast } from "./Toaster";
import type { DeviceSession } from "./types";

const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });
};

/** Settings section: where this account is signed in right now, with a way to sign any of them out. */
export function DevicesSettings() {
  const { logout } = useAuth();
  const dialog = useDialog();
  const toast = useToast();
  const [rows, setRows] = useState<DeviceSession[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => { api.sessions().then((r) => { setRows(r.sessions); setError(""); }).catch((e) => setError(e instanceof Error ? e.message : "Could not load the devices.")); }, []);
  useEffect(load, [load]);

  const signOut = async (s: DeviceSession) => {
    const ok = await dialog.confirm({ title: s.current ? "Sign out this device?" : "Sign out that device?", message: `${s.device}${s.ip ? ` · ${s.ip}` : ""}. ${s.current ? "You will be asked to sign in again." : "It is signed out at its next action."}`, confirmLabel: "Sign out", icon: "logout" });
    if (!ok) return;
    setBusy(true);
    try {
      await api.revokeSession(s.id);
      if (s.current) { logout(); return; }
      toast.ok("Device signed out.");
      load();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not sign it out."); load(); } finally { setBusy(false); }
  };
  const signOutOthers = async () => {
    const ok = await dialog.confirm({ title: "Sign out every other device?", message: "This device stays signed in.", confirmLabel: "Sign them out", icon: "logout" });
    if (!ok) return;
    setBusy(true);
    try { const r = await api.revokeOtherSessions(); toast.ok(r.signedOut ? `${r.signedOut} device(s) signed out.` : "No other devices."); load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not sign them out."); } finally { setBusy(false); }
  };

  if (rows === null) return error ? <p className="form-error" role="alert">{error}</p> : <p className="muted small"><Spinner /> Loading…</p>;
  const others = rows.filter((r) => !r.current).length;
  return (
    <div className="settings-group devices">
      <h3 className="bk-h">Signed-in devices <small>a sign-in lasts 12 hours</small></h3>
      <ul className="device-list">
        {rows.map((s) => (
          <li key={s.id} className={`device ${s.current ? "me" : ""}`}>
            <span className="device-main">
              <strong>{s.device}</strong>{s.current && <span className="chip approved">This device</span>}
              <small className="muted">{s.ip ? `${s.ip} · ` : ""}active {ago(s.lastSeenAt)} · signed in {ago(s.createdAt)}</small>
            </span>
            <button type="button" className="ghost dark mini" disabled={busy} onClick={() => void signOut(s)}><Icon name="logout" />Sign out</button>
          </li>
        ))}
      </ul>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="open-row">
        <button type="button" className="ghost dark" disabled={busy || others === 0} onClick={() => void signOutOthers()}>Sign out all other devices</button>
      </div>
      <p className="muted small">Not yours? Sign it out, then change your password: that ends every sign-in at once.</p>
    </div>
  );
}
