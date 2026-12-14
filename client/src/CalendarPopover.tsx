import { useState } from "react";

const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const WEEK = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

/** A month grid that opens on hover (a browser's own date picker can only open from a click). Picking a day closes it. */
export function CalendarPopover({ value, onPick }: { value: string; onPick: (day: string) => void }) {
  const start = value ? new Date(`${value}T00:00:00`) : new Date();
  const [shown, setShown] = useState({ y: start.getFullYear(), m: start.getMonth() });
  const now = new Date();
  const todayIso = iso(now.getFullYear(), now.getMonth(), now.getDate());
  const lead = new Date(shown.y, shown.m, 1).getDay();
  const days = new Date(shown.y, shown.m + 1, 0).getDate();
  const step = (n: number) => setShown(({ y, m }) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });

  return (
    <>
    <div className="cal-blur" aria-hidden="true" />
    <div className="cal-pop" role="dialog" aria-label="Choose a date">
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
