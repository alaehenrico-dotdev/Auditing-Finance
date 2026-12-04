import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";

const HOURS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
const pad = (n: number) => String(n).padStart(2, "0");

/** "HH:MM" (24 h, what the server stores) <-> 12 h parts. An empty or bad value reads as not set. */
function parts(v: string): { h: number; m: number; pm: boolean } | null {
  const m = /^(\d{2}):(\d{2})$/.exec(v);
  if (!m) return null;
  const h24 = Number(m[1]);
  if (h24 > 23 || Number(m[2]) > 59) return null;
  return { h: h24 % 12 === 0 ? 12 : h24 % 12, m: Number(m[2]), pm: h24 >= 12 };
}
const build = (h: number, m: number, pm: boolean) => `${pad((h % 12) + (pm ? 12 : 0))}:${pad(m)}`;
export const formatTime = (v: string) => { const p = parts(v); return p ? `${p.h}:${pad(p.m)} ${p.pm ? "PM" : "AM"}` : ""; };

/** A time box that opens big, tappable hour / minute / AM-PM buttons instead of the browser's tiny scroll lists. */
export function TimeField({ value, onChange, disabled, label }: { value: string; onChange: (v: string) => void; disabled?: boolean; label: string }) {
  const [open, setOpen] = useState(false);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const box = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const p = parts(value);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => box.current && setRect(box.current.getBoundingClientRect());
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!pop.current?.contains(e.target as Node) && !box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); box.current?.focus(); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", key); };
  }, [open]);

  const set = (next: Partial<{ h: number; m: number; pm: boolean }>) => {
    const cur = p ?? { h: 8, m: 0, pm: false };
    const n = { ...cur, ...next };
    onChange(build(n.h, n.m, n.pm));
  };

  const zoom = open ? parseFloat(getComputedStyle(document.body).zoom) || 1 : 1;
  const below = rect ? rect.bottom + 330 < window.innerHeight || rect.top < 330 : true;

  return (
    <>
      <button ref={box} type="button" className={`time-field${p ? "" : " empty"}`} disabled={disabled} aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span>{formatTime(value) || "Set time"}</span>
        <Icon name="clock" size={15} />
      </button>
      {open && rect && createPortal(
        <div
          ref={pop}
          className="time-pop no-print"
          role="dialog"
          aria-label={label}
          style={{ left: Math.max(8, Math.min(rect.left, window.innerWidth - 300)) / zoom, ...(below ? { top: (rect.bottom + 4) / zoom } : { bottom: (window.innerHeight - rect.top + 4) / zoom }) }}
        >
          <div className="time-cols">
            <div>
              <small>Hour</small>
              <div className="time-grid">
                {HOURS.map((h) => <button key={h} type="button" className={p?.h === h ? "on" : ""} onClick={() => set({ h })}>{h}</button>)}
              </div>
            </div>
            <div>
              <small>Minute</small>
              <div className="time-grid">
                {MINUTES.map((m) => <button key={m} type="button" className={p?.m === m ? "on" : ""} onClick={() => set({ m })}>{pad(m)}</button>)}
              </div>
            </div>
            <div>
              <small>&nbsp;</small>
              <div className="time-ampm">
                <button type="button" className={p && !p.pm ? "on" : ""} onClick={() => set({ pm: false })}>AM</button>
                <button type="button" className={p?.pm ? "on" : ""} onClick={() => set({ pm: true })}>PM</button>
              </div>
            </div>
          </div>
          <div className="time-foot">
            <button type="button" className="mini link" onClick={() => { const d = new Date(); onChange(`${pad(d.getHours())}:${pad(d.getMinutes())}`); }}>Now</button>
            <button type="button" className="mini" disabled={!p} onClick={() => { setOpen(false); box.current?.focus(); }}><Icon name="check" />Done</button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
