import { useState } from "react";
import { Link, Navigate, Outlet } from "react-router-dom";
import { Icon } from "../Icon";
import { ThemeToggle } from "../ThemeToggle";
import { SettingsDialog } from "../SettingsDialog";
import { useDialog } from "../Dialogs";
import { useAuth } from "../auth";
import type { Role } from "../types";

/** Signed-in frame. `role` keeps an encoder out of the admin pages and the other way round. */
export function Shell({ role }: { role: Role }) {
  const { user, loading, logout } = useAuth();
  const dialog = useDialog();
  const [settingsOpen, setSettingsOpen] = useState(false);
  if (loading) return <p className="center-note">Loading…</p>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== role) return <Navigate to="/" replace />;

  return (
    <>
      <header className="shell-bar no-print">
        <Link to="/" className="fr-brand">
          <img src="/alaeh-logo.png" alt="" />
          <span title="Auditing & Finance System">Ala Eh Product Ventures</span>
        </Link>
        <div className="shell-user">
          <Link to={user.role === "ADMIN" ? "/admin/slips" : "/slips"} className="ghost-link">Slips</Link>
          <span>{user.name} <em>({user.role === "ADMIN" ? "Admin" : "Encoder"})</em></span>
          <ThemeToggle />
          <button className="ghost settings-btn" aria-label="Settings" title="Settings" onClick={() => setSettingsOpen(true)}><Icon name="settings" size={16} /></button>
          <button className="ghost signout" onClick={async () => { if (await dialog.confirm({ title: "Sign out?", message: "Anything not yet saved stays on this device and comes back when you sign in again.", confirmLabel: "Sign out", icon: "logout" })) logout(); }}><Icon name="logout" />Sign out</button>
        </div>
      </header>
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      <Outlet />
    </>
  );
}
