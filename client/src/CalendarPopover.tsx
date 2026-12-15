import { useEffect, useRef, useState } from "react";

const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const WEEK = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

/** A month grid centred on the screen over a blurred page. It opens on hover or click; picking a day, a click outside, Escape or leaving it for the page behind closes it. */
export function CalendarPopover({ value, onPick, onClose }: { value: string; onPick: (day: string) => void; onClose: () => void }) {
  const start = value ? new Date(`${value}T00:00:00`) : new Date();
  const [shown, setShown] = useState({ y: start.getFullYear(), m: start.getMonth() });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  // Hover opens it (see the date control); moving off both the control and the card, onto the page behind, closes it after a short grace
  // period, so the pointer can travel from the control to the card in the middle.
  const grace = useRef<number | undefined>(undefined);
  const stop = () => window.clearTimeout(grace.current);
  const startClose = () => { stop(); grace.current = window.setTimeout(onClose, 650); };
  useEffect(() => stop, []);
  const now = new Date();
  const todayIso = iso(now.getFullYear(), now.getMonth(), now.getDate());
  const lead = new Date(shown.y, shown.m, 1).getDay();
  const days = new Date(shown.y, shown.m + 1, 0).getDate();
  const step = (n: number) => setShown(({ y, m }) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });

  return (
    <>
    <div className="cal-blur" aria-hidden="true" onClick={onClose} onMouseEnter={startClose} onMouseLeave={stop} />
    <div className="cal-pop" role="dialog" aria-label="Choose a date" onMouseEnter={stop}>
      <div className="cal-head">
        <button type="button" className="ghost dark" aria-label="Previous month" onClick={() => step(-1)}>‹</button>
        <strong>{new Date(shown.y, shown.m, 1).toLocaleDateString("en-PH", { month: "long", year: "numeric" })}</strong>
        <button type="button" className="ghost dark" aria-label="Next month" onClick={() => step(1)}>›</button>
      </div>
      <div className="cal-grid">
        {WEEK.map((w) => <span key={w} className="cal-dow">{w}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const day = iso(shown.y, shown.m, i + 1);
          return <button type="button" key={day} className={`cal-day${day === value ? " on" : ""}${day === todayIso ? " today" : ""}`} aria-pressed={day === value} onClick={() => onPick(day)}>{i + 1}</button>;
        })}
      </div>
    </div>
    </>
  );
}
