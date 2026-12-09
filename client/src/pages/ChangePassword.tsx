import { useState, type FormEvent } from "react";
import { Icon } from "../Icon";
import { useAuth } from "../auth";
import { Spinner } from "../Loader";

/** Shown instead of the app on first login (temporary password). The server refuses everything else until this is done. */
export function ChangePassword() {
  const { user, changePassword, logout } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const tooShort = next.length > 0 && next.length < 10;
  const mismatch = confirm.length > 0 && next !== confirm;
  const ready = current !== "" && next.length >= 10 && next === confirm;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError("");
    try {
      await changePassword(current, next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change the password.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <form className="card login" onSubmit={submit}>
        <img src="/alaeh-logo.png" alt="Ala Eh Product Ventures" />
        <h1>Choose your password</h1>
        <p className="muted">Hi {user?.name}. You signed in with a temporary password. Set your own to continue.</p>
        <label className="field">
          <span>Temporary password</span>
          <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" autoFocus />
        </label>
        <label className="field">
          <span>New password (at least 10 characters)</span>
          <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
        </label>
        {tooShort && <p className="form-error">Use at least 10 characters.</p>}
        <label className="field">
          <span>Repeat new password</span>
          <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        </label>
        {mismatch && <p className="form-error">The two passwords do not match.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button disabled={busy || !ready} aria-busy={busy}>{busy ? <><Spinner />Saving…</> : <><Icon name="login" />Save and continue</>}</button>
        <button type="button" className="ghost" onClick={logout}><Icon name="logout" />Sign out</button>
      </form>
    </div>
  );
}
