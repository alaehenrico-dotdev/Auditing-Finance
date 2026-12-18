import { useEffect, useState } from "react";
import { Icon } from "./Icon";

export interface SheetQuery { q: string; from: string; to: string }
export const NO_QUERY: SheetQuery = { q: "", from: "", to: "" };
export const isSearching = (v: SheetQuery) => !!(v.q || v.from || v.to);

const DEBOUNCE_MS = 300;

/** A search box (sheets by person, sale, expense, receipt, slip number or date) and a date range above a list of sheets. */
export function SheetSearch({ value, onChange }: { value: SheetQuery; onChange: (next: SheetQuery) => void }) {
  const [text, setText] = useState(value.q);

  // Typing waits a moment before the list is asked again.
  useEffect(() => {
    const next = text.trim();
    if (next === value.q) return;
    const timer = window.setTimeout(() => onChange({ ...value, q: next }), DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [text, value, onChange]);

  return (
    <div className="sheet-search" role="search">
      <label className="ss-box">
        <Icon name="search" size={16} />
        <input type="search" value={text} maxLength={60} placeholder="Search name, receipt, slip number (SL-000123), date 2026-12-18" aria-label="Search sheets" onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="ss-range" role="group" aria-label="Sheet date range">
        <input type="date" aria-label="From date" value={value.from} max={value.to || undefined} onChange={(e) => onChange({ ...value, from: e.target.value })} />
        <i aria-hidden="true">to</i>
        <input type="date" aria-label="To date" value={value.to} min={value.from || undefined} onChange={(e) => onChange({ ...value, to: e.target.value })} />
      </div>
      {isSearching(value) || text ? <button type="button" className="ghost dark mini" onClick={() => { setText(""); onChange(NO_QUERY); }}>Clear</button> : null}
    </div>
  );
}
