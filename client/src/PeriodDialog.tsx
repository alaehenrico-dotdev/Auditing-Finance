import { useEffect, useState, type FormEvent } from "react";
import { Icon, type IconName } from "./Icon";
import { monthOf, periodLabel, rangeProblem, weekOf, type Period, type PeriodScope } from "./lib/period";

export interface PeriodChoice { scope: PeriodScope; period: Period; preparedBy: string }

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SCOPES: { id: PeriodScope; label: string }[] = [{ id: "day", label: "This day" }, { id: "week", label: "A week" }, { id: "month", label: "A month" }, { id: "range", label: "Pick dates" }];

/** Asks what to print or export (this day, a week, a month, or any dates from one to another) and the Prepared by name that goes on the paper. */
export function PeriodDialog({ title, icon, sheetDate, initialName, onChoose, onClose }: {
  title: string; icon: IconName; sheetDate: string; initialName: string;
  onChoose: (c: PeriodChoice) => void; onClose: () => void;
}) {
  const [scope, setScope] = useState<PeriodScope>("day");
  const [date, setDate] = useState(sheetDate);
  const [year, setYear] = useState(Number(sheetDate.slice(0, 4)));
  const [month, setMonth] = useState(Number(sheetDate.slice(5, 7)));
  const [from, setFrom] = useState(sheetDate);
  const [to, setTo] = useState(sheetDate);
  const [name, setName] = useState(initialName);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const period: Period = scope === "day" ? { from: sheetDate, to: sheetDate } : scope === "week" ? weekOf(date) : scope === "range" ? { from, to } : monthOf(year, month);
  const valid = name.trim().length >= 2 && (scope !== "week" || date !== "") && (scope !== "month" || (year >= 2000 && year <= 2100)) && (scope !== "range" || rangeProblem(period) === "");
  const problem = scope === "range" ? rangeProblem(period) : "";

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid) onChoose({ scope, period, preparedBy: name.trim() });
  };

  return (
    <div className="dialog-back dialog-top no-print" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="card dialog dialog-box" role="dialog" aria-modal="true" aria-label={title} onSubmit={submit}>
        <div className="dialog-head"><span className="dialog-ico"><Icon name={icon} size={18} /></span><h2>{title}</h2></div>
        <div className="period-scopes" role="group" aria-label="What to include">
          {SCOPES.map((s) => <button key={s.id} type="button" className={`hist-chip ${scope === s.id ? "on" : ""}`} aria-pressed={scope === s.id} onClick={() => setScope(s.id)}>{s.label}</button>)}
        </div>
        {scope === "week" && <label className="field"><span>Any day in the week</span><input type="date" min="2000-01-01" max="2100-12-31" value={date} onChange={(e) => setDate(e.target.value)} /></label>}
        {scope === "month" && (
          <div className="period-month">
            <label className="field"><span>Month</span><select value={month} onChange={(e) => setMonth(Number(e.target.value))}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></label>
            <label className="field"><span>Year</span><input className="num" inputMode="numeric" value={year} onChange={(e) => setYear(Number(e.target.value.replace(/\D/g, "").slice(0, 4)))} /></label>
          </div>
        )}
        {scope === "range" && (
          <div className="period-range">
            <label className="field"><span>From</span><input type="date" min="2000-01-01" max="2100-12-31" value={from} onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} /></label>
            <label className="field"><span>To</span><input type="date" min={from || "2000-01-01"} max="2100-12-31" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
        )}
        {problem && <p className="form-error" role="alert">{problem}</p>}
        <p className="muted small">{scope === "day" ? `This sheet: ${periodLabel(period)}.` : `${periodLabel(period)}. Every submitted or approved sheet you can see in that period, one after the other, with all the details of the daily report.`}</p>
        <label className="field"><span>Prepared by</span><input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoComplete="off" /></label>
        <div className="dialog-actions">
          <button type="button" className="ghost dark" onClick={onClose}>Cancel</button>
          <button disabled={!valid}><Icon name={icon} />Continue</button>
        </div>
      </form>
    </div>
  );
}
