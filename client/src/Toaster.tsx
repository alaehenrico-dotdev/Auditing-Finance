import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Toasts in the top right corner, styled like the Stocks Monitoring System's: a coloured icon badge, the
 * message, a close X in the corner, and a border that drains around the toast over its 4 seconds.
 * Hovering pauses the countdown. Every toast counts down, errors included; only one with an action button stays until pressed or closed.
 */
const LIFETIME_MS = 4000;
const TICK_MS = 100;

export type ToastVariant = "success" | "error" | "info" | "warning";
interface ToastItem { id: number; variant: ToastVariant; text: string; action?: { label: string; run: () => void } }
interface Api {
  ok: (text: string) => void;
  error: (text: string) => void;
  info: (text: string) => void;
  warn: (text: string) => void;
  /** A notice with a button. It stays until the button or the X is pressed. */
  action: (text: string, label: string, run: () => void) => void;
}

const Ctx = createContext<Api | null>(null);

const LABEL: Record<ToastVariant, string> = { success: "Success", error: "Error", info: "Information", warning: "Warning" };

/** 16px glyphs drawn as paths: typed characters sit off-centre at this size. */
function Glyph({ variant }: { variant: ToastVariant }) {
  const s = { strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none", stroke: "currentColor" };
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden focusable="false">
      {variant === "success" && <path d="M3.5 8.5 6.5 11.5 12.5 5" {...s} />}
      {variant === "error" && <path d="M4.5 4.5 11.5 11.5M11.5 4.5 4.5 11.5" {...s} />}
      {(variant === "info" || variant === "warning") && (
        <>
          <circle cx="8" cy="8" r="5.75" {...s} />
          <path d={variant === "warning" ? "M8 5.25V8.5M8 10.75v.01" : "M8 7.5v3.25M8 5.25v.01"} {...s} />
        </>
      )}
    </svg>
  );
}

function Toast({ item, onDone }: { item: ToastItem; onDone: (id: number) => void }) {
  const timed = !item.action;
  const [left, setLeft] = useState(LIFETIME_MS);
  const paused = useRef(false);

  useEffect(() => {
    if (!timed) return;
    const t = setInterval(() => {
      if (!paused.current) setLeft((l) => Math.max(0, l - TICK_MS));
    }, TICK_MS);
    return () => clearInterval(t);
  }, [timed]);
  useEffect(() => {
    if (timed && left === 0) onDone(item.id);
  }, [timed, left, item.id, onDone]);

  return (
    <div
      className={`toast ${item.variant}`}
      role={item.variant === "error" ? "alert" : "status"}
      onMouseEnter={() => { paused.current = true; }}
      onMouseLeave={() => { paused.current = false; }}
    >
      {timed && (
        <svg className="toast-timer" aria-hidden focusable="false">
          <rect pathLength={1} style={{ strokeDashoffset: 1 - left / LIFETIME_MS }} />
        </svg>
      )}
      <span className="toast-icon" role="img" aria-label={LABEL[item.variant]}><Glyph variant={item.variant} /></span>
      <div className="toast-message">
        {item.text}
        {item.action && <button className="toast-action" onClick={() => { item.action!.run(); onDone(item.id); }}>{item.action.label}</button>}
      </div>
      <button className="toast-close" aria-label="Dismiss" title="Dismiss" onClick={() => onDone(item.id)}>
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden focusable="false">
          <path d="M4 4 12 12M12 4 4 12" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const push = useCallback((variant: ToastVariant, text: string, action?: ToastItem["action"]) => setItems((p) => [...p.filter((t) => !(action && t.action && t.text === text)).slice(-3), { id: next.current++, variant, text, action }]), []);
  const done = useCallback((id: number) => setItems((p) => p.filter((t) => t.id !== id)), []);
  const api = useRef<Api>({
    ok: (t) => push("success", t),
    error: (t) => push("error", t),
    info: (t) => push("info", t),
    warn: (t) => push("warning", t),
    action: (t, label, run) => push("info", t, { label, run }),
  });
  return (
    <Ctx.Provider value={api.current}>
      {children}
      <div className="toasts no-print">{items.map((t) => <Toast key={t.id} item={t} onDone={done} />)}</div>
    </Ctx.Provider>
  );
}

export function useToast(): Api {
  const v = useContext(Ctx);
  if (!v) throw new Error("useToast must be used inside ToastProvider");
  return v;
}
