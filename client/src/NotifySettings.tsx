import { useEffect, useState, type FormEvent } from "react";
import { api } from "./api";
import { Icon } from "./Icon";
import { Spinner } from "./Loader";
import { useToast } from "./Toaster";

const VALID = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/;

/** Settings section (admin): the address that gets an email when an encoder submits a sheet. Empty turns it off. */
export function NotifySettings() {
  const toast = useToast();
  const [saved, setSaved] = useState<string | null>(null);
  const [smtp, setSmtp] = useState(true);
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.notifyGet().then((r) => { setSaved(r.email); setEmail(r.email); setSmtp(r.smtp); }).catch((e) => setError(e instanceof Error ? e.message : "Could not load.")); }, []);

  const value = email.trim();
  const invalid = value !== "" && !VALID.test(value);
  const changed = saved !== null && value !== saved;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (invalid || !changed) return;
    setBusy(true); setError("");
    try {
      const r = await api.notifySet(value);
      setSaved(r.email); setEmail(r.email); setSmtp(r.smtp);
      toast.ok(r.email ? "Notification email saved." : "Notification email turned off.");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save."); } finally { setBusy(false); }
  };
  const test = async () => {
    setBusy(true); setError("");
    try { await api.notifyTest(); toast.ok("Test email sent."); } catch (err) { setError(err instanceof Error ? err.message : "Could not send."); } finally { setBusy(false); }
  };

  if (saved === null) return error ? <p className="form-error" role="alert">{error}</p> : null;
  return (
    <form className="settings-group" onSubmit={save}>
      <h3 className="bk-h">Submitted-sheet email <small>{saved ? "sent when an encoder submits a sheet" : "off: no address set"}</small></h3>
      <label className="field"><span>Email address</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@company.com" autoComplete="email" /></label>
      {invalid && <p className="form-error">Enter a valid email address.</p>}
      {!smtp && <p className="form-error">The server has no mail account set up (SMTP_HOST), so nothing can be sent yet.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="open-row">
        <button disabled={busy || invalid || !changed} aria-busy={busy}>{busy ? <Spinner /> : <Icon name="check" />}Save</button>
        <button type="button" className="ghost dark" disabled={busy || !saved || changed} onClick={() => void test()}>Send test email</button>
      </div>
      <p className="muted small">Leave it empty and save to turn the email off.</p>
    </form>
  );
}
