import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import { BgIcon, Icon } from "../Icon";
import { ThemeToggle } from "../ThemeToggle";
import { SettingsDialog } from "../SettingsDialog";
import { AppFooter } from "../AppFooter";
import { useDialog } from "../Dialogs";
import { api } from "../api";
import { useAuth } from "../auth";
import { useAutoPcCopy, usePcCopyDue } from "../hooks/usePcCopy";
import { loadDashboard } from "../lib/dashboardCache";
import type { Role } from "../types";
import { PageLoader } from "../Loader";

/** Signed-in frame. `role` keeps an encoder out of the admin pages and the other way round. */
export function Shell({ role }: { role: Role }) {
  const { user, loading, logout } = useAuth();
  const dialog = useDialog();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [gearSpin, setGearSpin] = useState(false);
  // On a sheet the Slips button sits beside History, so it is not repeated up here.
  const onSheet = /\/reports\/\d+/.test(useLocation().pathname);
  // The sheet's action bar sticks just below this header, so it needs to know how tall the header is.
  const bar = useRef<HTMLElement>(null);
  const shown = !loading && !!user && user.role === role;
  const pcCopyDue = usePcCopyDue();
  useAutoPcCopy(shown);
  // Admins: how many sheets wait for approval. Refreshed on every page change, when the tab regains focus and every minute.
  const [waiting, setWaiting] = useState(0);
  // The sliding highlight behind the open admin tab: measured from the tab itself so it follows its width (the badge changes it).
  const tabs = useRef<HTMLElement>(null);
  const [slide, setSlide] = useState<{ x: number; w: number; ready: boolean } | null>(null);
  const path = useLocation().pathname;
  useLayoutEffect(() => {
    const nav = tabs.current;
    if (!nav) return;
    const place = () => {
      const on = nav.querySelector<HTMLElement>("a.active");
      setSlide((p) => (on ? { x: on.offsetLeft, w: on.offsetWidth, ready: p !== null } : null));
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(nav);
    nav.querySelectorAll("a").forEach((a) => ro.observe(a));
    return () => ro.disconnect();
  }, [path, shown, waiting]);
  useEffect(() => {
    if (!shown || role !== "ADMIN") return;
    const load = () => api.list({ status: "PUBLISHED", limit: 1 }).then((r) => setWaiting(r.total)).catch(() => undefined);
    load();
    const timer = window.setInterval(load, 60_000);
    window.addEventListener("focus", load);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", load); };
  }, [shown, role, path]);
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const set = () => document.documentElement.style.setProperty("--shell-h", `${el.offsetHeight + 16}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, [shown]);
  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== role) return <Navigate to="/" replace />;

  return (
    <>
      <header ref={bar} className="shell-bar no-print">
        <Link to="/" className="fr-brand">
          <img src="/alaeh-logo.png" alt="" />
          <span>Ala Eh Auditing and Finance System</span>
        </Link>
        {user.role === "ADMIN" && (
          <nav ref={tabs} className="shell-tabs" aria-label="Admin sections">
            {slide && <span className={`tab-ind ${slide.ready ? "ready" : ""}`} aria-hidden="true" style={{ width: slide.w, transform: `translateX(${slide.x}px)` }} />}
            <NavLink to="/admin/dashboard" onPointerEnter={() => void loadDashboard(30).catch(() => undefined)}>Dashboard</NavLink>
            <NavLink to="/admin" end>Sheets{waiting > 0 && <span className="tab-badge" title={`${waiting} sheet(s) waiting for approval`} aria-label={`${waiting} waiting for approval`}>{waiting > 99 ? "99+" : waiting}</span>}</NavLink>
            <NavLink to="/admin/monitoring">Monitoring</NavLink>
            <NavLink to="/admin/exports">Exports</NavLink>
            <NavLink to="/admin/audit">Audit log</NavLink>
          </nav>
        )}
        <div className="shell-user">
          {!onSheet && user.role === "ENCODER" && <NavLink to="/forms" className="slips-tab"><BgIcon name="file" size={44} />Forms</NavLink>}
          {!onSheet && <NavLink to={user.role === "ADMIN" ? "/admin/slips" : "/slips"} className="slips-tab"><BgIcon name="slip" size={44} />Slips</NavLink>}
          <span>{user.name} <em>({user.role === "ADMIN" ? "Admin" : "Encoder"})</em></span>
          <ThemeToggle />
          <button className="ghost settings-btn" aria-label="Settings" title="Settings" onClick={() => { setGearSpin(true); setSettingsOpen(true); }}><span className={`gear ${gearSpin ? "spin" : ""}`} onAnimationEnd={() => setGearSpin(false)}><Icon name="settings" size={16} /></span>{pcCopyDue && <i className="due-dot" aria-label="A copy on this PC is due" />}</button>
          <button className="ghost signout" onClick={async () => { if (await dialog.confirm({ title: "Sign out?", message: "Anything not yet saved stays on this device and comes back when you sign in again.", confirmLabel: "Sign out", icon: "logout" })) logout(); }}><Icon name="logout" />Sign out</button>
        </div>
      </header>
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      <Outlet />
      <AppFooter />
    </>
  );
}
