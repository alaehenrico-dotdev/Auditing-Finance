import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";

/**
 * In-app dialogs, centred on the screen, replacing the browser's confirm / prompt / alert boxes.
 * Enter confirms, Escape cancels, and the safe button is focused first for risky actions.
 */
export interface DialogOptions {
  title: string;
  message?: string;
  /** Extra lines shown as a list (for example the problems found under Checks). */
  details?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button, for actions that cannot be undone. */
  danger?: boolean;
  icon?: IconName;
}
export interface AskOptions extends DialogOptions {
  /** Label of the text box. */
  label: string;
  /** The answer must be at least this long before the button works. */
  minLength?: number;
  placeholder?: string;
  /** Text the box starts with. */
  initial?: string;
}

interface Api {
  confirm: (o: DialogOptions) => Promise<boolean>;
  alert: (o: DialogOptions) => Promise<void>;
  ask: (o: AskOptions) => Promise<string | null>;
}

type Open =
  | { kind: "confirm"; o: DialogOptions; done: (v: boolean) => void }
  | { kind: "alert"; o: DialogOptions; done: () => void }
  | { kind: "ask"; o: AskOptions; done: (v: string | null) => void };

const Ctx = createContext<Api | null>(null);

function Box({ open, close }: { open: Open; close: (v: boolean | string | null) => void }) {
  const o = open.o;
  const [text, setText] = useState(open.kind === "ask" ? open.o.initial ?? "" : "");
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const ask = open.kind === "ask" ? open.o : null;
  const tooShort = ask ? text.trim().length < (ask.minLength ?? 1) : false;

  useEffect(() => {
    // Risky actions start on Cancel so a stray Enter does not do harm.
    if (open.kind === "ask") return;
    (o.danger ? cancelRef.current : confirmRef.current)?.focus();
  }, [open, o.danger]);

  const accept = () => {
    if (open.kind === "ask") return tooShort ? undefined : close(text.trim());
    close(true);
  };
  const cancel = () => close(open.kind === "ask" ? null : false);

  return (
    <div
      className="dialog-back dialog-top no-print"
      onMouseDown={(e) => { if (e.target === e.currentTarget && open.kind !== "alert") cancel(); }}
      onKeyDown={(e) => {
        if (e.key === "Escape") { e.stopPropagation(); cancel(); }
        else if (e.key === "Enter" && !(e.target as HTMLElement).matches("button")) { e.preventDefault(); accept(); }
      }}
    >
      <section className="card dialog dialog-box" role="dialog" aria-modal="true" aria-label={o.title}>
        <div className="dialog-head">
          <span className={`dialog-ico ${o.danger ? "danger" : ""}`}><Icon name={o.icon ?? (o.danger ? "x" : "check")} size={18} /></span>
          <h2>{o.title}</h2>
        </div>
        {o.message && <p className="dialog-msg">{o.message}</p>}
        {o.details && o.details.length > 0 && <ul className="dialog-list">{o.details.map((d) => <li key={d}>{d}</li>)}</ul>}
        {ask && (
          <label className="field">
            <span>{ask.label}</span>
            <input autoFocus value={text} placeholder={ask.placeholder} onChange={(e) => setText(e.target.value)} aria-label={ask.label} />
          </label>
        )}
        <div className="dialog-actions">
          {open.kind !== "alert" && <button ref={cancelRef} className="ghost dark" onClick={cancel}>{o.cancelLabel ?? "Cancel"}</button>}
          <button ref={confirmRef} className={o.danger ? "danger solid" : ""} disabled={tooShort} onClick={accept}>{o.confirmLabel ?? (open.kind === "alert" ? "OK" : "Confirm")}</button>
        </div>
      </section>
    </div>
  );
}

export function DialogProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<Open | null>(null);

  const api = useRef<Api>({
    confirm: (o) => new Promise((res) => setOpen({ kind: "confirm", o, done: res })),
    alert: (o) => new Promise((res) => setOpen({ kind: "alert", o, done: () => res() })),
    ask: (o) => new Promise((res) => setOpen({ kind: "ask", o, done: res })),
  });

  const close = useCallback((v: boolean | string | null) => {
    setOpen((cur) => {
      if (!cur) return cur;
      if (cur.kind === "confirm") cur.done(v === true);
      else if (cur.kind === "alert") cur.done();
      else cur.done(typeof v === "string" ? v : null);
      return null;
    });
  }, []);

  return (
    <Ctx.Provider value={api.current}>
      {children}
      {/* Drawn on the page itself (not inside the app container), so it is always above the other dialogs, which are drawn there too. */}
      {open && createPortal(<Box key={open.o.title + open.kind} open={open} close={close} />, document.body)}
    </Ctx.Provider>
  );
}

export function useDialog(): Api {
  const v = useContext(Ctx);
  if (!v) throw new Error("useDialog must be used inside DialogProvider");
  return v;
}
