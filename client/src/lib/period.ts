export type PeriodScope = "day" | "week" | "month" | "range";
export interface Period { from: string; to: string }

const MS_DAY = 86_400_000;
const parse = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Monday to Sunday around the given date. */
export function weekOf(date: string): Period {
  const d = parse(date);
  const sinceMonday = (d.getUTCDay() + 6) % 7;
  const monday = new Date(d.getTime() - sinceMonday * MS_DAY);
  return { from: iso(monday), to: iso(new Date(monday.getTime() + 6 * MS_DAY)) };
}

/** The first to the last day of a month (month 1 to 12). */
export function monthOf(year: number, month: number): Period {
  return { from: iso(new Date(Date.UTC(year, month - 1, 1))), to: iso(new Date(Date.UTC(year, month, 0))) };
}

export const periodLabel = (p: Period) => {
  const f = (s: string) => parse(s).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return p.from === p.to ? f(p.from) : `${f(p.from)} to ${f(p.to)}`;
};

/** The server takes at most this many days in one document. */
export const MAX_RANGE_DAYS = 366;

/** Why a chosen from/to cannot be used, or "" when it can. */
export function rangeProblem(p: Period): string {
  if (!p.from || !p.to) return "Choose both dates.";
  if (p.from > p.to) return "The start date is after the end date.";
  if ((parse(p.to).getTime() - parse(p.from).getTime()) / MS_DAY >= MAX_RANGE_DAYS) return `Choose at most ${MAX_RANGE_DAYS} days.`;
  return "";
}
