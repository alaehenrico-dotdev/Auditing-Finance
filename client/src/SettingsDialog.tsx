import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Icon, type IconName } from "./Icon";
import { ThemeToggle } from "./ThemeToggle";
import { useAuth } from "./auth";
import { BackupsPanel } from "./BackupsPanel";
import { PasscodeSettings } from "./PasscodeSettings";
import { DevicesSettings } from "./DevicesSettings";
import { NotifySettings } from "./NotifySettings";
import { usePcCopyDue } from "./hooks/usePcCopy";
import { setLayout, useLayout, type SheetLayout } from "./lib/layout";

const CHOICES: { id: SheetLayout; name: string; note: string }[] = [
  { id: "classic", name: "Classic", note: "Nagastos and Pumasok side by side, then Remitted and the Cash summary below." },
  { id: "cards", name: "Cards", note: "One input card that switches between Nagastos and Pumasok, with Remitted, Cash summary and History beside it." },
];

const TABS: { id: string; label: string; icon: IconName }[] = [
  { id: "display", label: "Display", icon: "eye" },
  { id: "withdraw", label: "Withdraw passcode", icon: "wallet" },
  { id: "devices", label: "Devices", icon: "login" },
  { id: "backups", label: "Backups", icon: "save" },
  { id: "notify", label: "Notifications", icon: "file" },
];

function DisplayTab() {
  const layout = useLayout();
  return (
    <>
      <fieldset className="settings-group">
        <legend>Sheet layout</legend>
        <div className="layout-choices">
          {CHOICES.map((c) => (
            <label key={c.id} className={`layout-choice ${layout === c.id ? "on" : ""}`}>
              <input type="radio" name="layout" checked={layout === c.id} onChange={() => setLayout(c.id)} />
              <span><strong>{c.name}</strong><small>{c.note}</small></span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="settings-group settings-row">
        <span>Light / dark mode</span>
        <ThemeToggle />
      </div>
      <p className="muted small">These choices are remembered on this device only.</p>
    </>
  );
}

/** Settings in tabs: per-device display choices, the withdraw passcode and backups. */
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { user } = useAuth();
  const copyDue = usePcCopyDue();
  const [tab, setTab] = useState("display");
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".dialog-top")) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Arrow keys move between tabs (roving focus), Home and End jump to the ends.
  const onTabKey = (e: KeyboardEvent, i: number) => {
    const to = e.key === "ArrowDown" || e.key === "ArrowRight" ? (i + 1) % TABS.length : e.key === "ArrowUp" || e.key === "ArrowLeft" ? (i + TABS.length - 1) % TABS.length : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    setTab(TABS[to]!.id);
    tabs.current[to]?.focus();
  };

  return (
    <div className="dialog-back no-print" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="card dialog dialog-box settings-box" role="dialog" aria-modal="true" aria-label="Settings">
        <div className="dialog-head">
          <span className="dialog-ico"><Icon name="settings" size={18} /></span>
          <h2>Settings</h2>
        </div>
        <div className="settings-body">
          <div className="settings-tabs" role="tablist" aria-label="Settings sections" aria-orientation="vertical">
            {TABS.map((t, i) => (
              <button key={t.id} ref={(el) => { tabs.current[i] = el; }} role="tab" id={`settings-tab-${t.id}`} aria-selected={tab === t.id} aria-controls="settings-panel" tabIndex={tab === t.id ? 0 : -1}
                className={`ghost settings-tab ${tab === t.id ? "on" : ""}`} onClick={() => setTab(t.id)} onKeyDown={(e) => onTabKey(e, i)}>
                <Icon name={t.icon} />{t.label}
                {t.id === "backups" && copyDue && <i className="due-dot inline" aria-label="A copy on this PC is due" />}
              </button>
            ))}
          </div>
          <div className="settings-panel" id="settings-panel" role="tabpanel" aria-labelledby={`settings-tab-${tab}`} tabIndex={0}>
            {tab === "display" && <DisplayTab />}
            {tab === "withdraw" && user && <PasscodeSettings />}
            {tab === "devices" && user && <DevicesSettings />}
            {tab === "backups" && user && <BackupsPanel />}
            {tab === "notify" && user?.role === "ADMIN" && <NotifySettings />}
          </div>
        </div>
        <div className="dialog-actions"><button autoFocus onClick={onClose}>Done</button></div>
      </section>
    </div>
  );
}
