import { useEffect } from "react";
import { Icon } from "./Icon";
import { ThemeToggle } from "./ThemeToggle";
import { useAuth } from "./auth";
import { BackupsPanel } from "./BackupsPanel";
import { PasscodeSettings } from "./PasscodeSettings";
import { setLayout, useLayout, type SheetLayout } from "./lib/layout";

const CHOICES: { id: SheetLayout; name: string; note: string }[] = [
  { id: "classic", name: "Classic", note: "Nagastos and Pumasok side by side, then Remitted and the Cash summary below." },
  { id: "cards", name: "Cards", note: "One input card that switches between Nagastos and Pumasok, with Remitted, Cash summary and History beside it." },
];

/** Per-device display settings. The sheet itself is unchanged by either layout. */
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const layout = useLayout();
  const { user } = useAuth();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".dialog-top")) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="dialog-back no-print" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="card dialog dialog-box settings-box" role="dialog" aria-modal="true" aria-label="Settings">
        <div className="dialog-head">
          <span className="dialog-ico"><Icon name="settings" size={18} /></span>
          <h2>Settings</h2>
        </div>
        <fieldset className="settings-group">
          <legend>Sheet layout</legend>
          {CHOICES.map((c) => (
            <label key={c.id} className={`layout-choice ${layout === c.id ? "on" : ""}`}>
              <input type="radio" name="layout" checked={layout === c.id} onChange={() => setLayout(c.id)} />
              <span><strong>{c.name}</strong><small>{c.note}</small></span>
            </label>
          ))}
        </fieldset>
        <div className="settings-group settings-row">
          <span>Light / dark mode</span>
          <ThemeToggle />
        </div>
        {user && <PasscodeSettings />}
        {user && <BackupsPanel />}
        <p className="muted small">These choices are remembered on this device only.</p>
        <div className="dialog-actions"><button autoFocus onClick={onClose}>Done</button></div>
      </section>
    </div>
  );
}
