import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "./api";
import { useAuth } from "./auth";
import { Icon } from "./Icon";
import { Spinner } from "./Loader";
import { useToast } from "./Toaster";

/**
 * Settings section: the shared passcode that authorises withdrawals. The first one is set with your account password;
 * after that, with the current passcode (an admin can use their account password if it was forgotten).
 */
export function PasscodeSettings() {
  const { user } = useAuth();
  const toast = useToast();
  const [isSet, setIsSet] = useState<boolean | null>(null);
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => { api.passcodeStatus().then((r) => setIsSet(r.set)).catch(() => setIsSet(null)); }, []);
  useEffect(load, [load]);

  const usePassword = isSet === false;
  const tooShort = next.length > 0 && next.length < 4;
  const mismatch = again.length > 0 && next !== again;
  const ready = !busy && next.length >= 4 && next === again && (usePassword ? password.length > 0 : current.length > 0);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError("");
    try {
      await api.setPasscode({ newPasscode: next, ...(usePassword ? { password } : { currentPasscode: current }) });
      toast.ok(isSet ? "Passcode changed." : "Passcode set.");
      setCurrent(""); setPassword(""); setNext(""); setAgain("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the passcode.");
    } finally {
      setBusy(false);
    }
  };

  if (isSet === null) return null;
  return (
    <>
    <form className="settings-group passcode" onSubmit={save}>
      <h3 className="bk-h">Withdraw passcode <small>{isSet ? "shared by everyone who can withdraw" : "not set yet: nobody can withdraw until it is"}</small></h3>
      {usePassword
        ? <label className="field"><span>Your account password</span><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
        : <label className="field"><span>Current passcode</span><input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="off" /></label>}
      <label className="field"><span>New passcode (4 to 20 characters)</span><input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" /></label>
      {tooShort && <p className="form-error">Use at least 4 characters.</p>}
      <label className="field"><span>Repeat new passcode</span><input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" /></label>
      {mismatch && <p className="form-error">The two passcodes do not match.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="open-row">
        <button disabled={!ready} aria-busy={busy}>{busy ? <Spinner /> : <Icon name="check" />}{isSet ? "Change passcode" : "Set passcode"}</button>
      </div>
    </form>
    {isSet && user?.role === "ADMIN" && <ResetPasscode onDone={load} />}
    </>
  );
}

/** Admin only: forgot the passcode? Replace it with a new one, confirmed with the admin's own account password. */
function ResetPasscode({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const [password, setPassword] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const mismatch = again.length > 0 && next !== again;
  const ready = !busy && password.length > 0 && next.length >= 4 && next === again;
  const reset = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true); setError("");
    try {
      await api.resetPasscode({ newPasscode: next, password });
      toast.ok("Passcode reset. Tell the people who withdraw the new one.");
      setPassword(""); setNext(""); setAgain("");
      onDone();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not reset the passcode."); } finally { setBusy(false); }
  };
  return (
    <form className="settings-group passcode" onSubmit={reset}>
      <h3 className="bk-h">Reset passcode <small>admin: forgot it? no current passcode needed</small></h3>
      <label className="field"><span>Your account password</span><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
      <label className="field"><span>New passcode (4 to 20 characters)</span><input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" /></label>
      <label className="field"><span>Repeat new passcode</span><input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" /></label>
      {mismatch && <p className="form-error">The two passcodes do not match.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="open-row"><button disabled={!ready} aria-busy={busy}>{busy ? <Spinner /> : <Icon name="check" />}Reset passcode</button></div>
    </form>
  );
}
