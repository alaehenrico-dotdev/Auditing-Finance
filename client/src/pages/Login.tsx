import { useState, type FormEvent } from "react";
import { Icon } from "../Icon";
import { Navigate } from "react-router-dom";
import { useAuth } from "../auth";
import { Spinner } from "../Loader";

export function Login() {
  const { user, login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await login(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <form className="login" onSubmit={submit}>
        <img src="/alaeh-logo.png" alt="Ala Eh Product Ventures" />
        <h1>Ala Eh Product Ventures</h1>
        <p className="muted login-sub">Auditing & Finance System</p>
        <label className="field">
          <span>Username</span>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus />
        </label>
        <label className="field">
          <span>Password</span>
          <span className="login-pass">
            <input type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            <button type="button" className="login-eye" aria-label={show ? "Hide password" : "Show password"} aria-pressed={show} title={show ? "Hide password" : "Show password"} onClick={() => setShow((v) => !v)}>
              <span key={String(show)} className="ico-swap"><Icon name={show ? "eyeOff" : "eye"} size={18} /></span>
            </button>
          </span>
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button disabled={busy || !username || !password} aria-busy={busy}>{busy ? <><Spinner />Signing in…</> : <><Icon name="login" />Sign in</>}</button>
      </form>
    </div>
  );
}
