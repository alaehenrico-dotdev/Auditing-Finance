const DAY_MS = 86_400_000;
const toMs = (iso: string) => Date.parse(`${iso}T00:00:00.000Z`);
const toIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Today's date in Philippine time, where the business runs. */
export const manilaToday = (now = new Date()) => toIso(now.getTime() + 8 * 3_600_000);

export interface MissingInput {
  from: string;
  to: string;
  /** Days that have a submitted, approved or returned sheet. */
  have: ReadonlySet<string>;
  today: string;
  /** Days of the week with no sheet expected, 0 = Sunday. */
  closedWeekdays: ReadonlySet<number>;
  /** The first day any sheet was submitted; nothing is missing before the system was in use. */
  firstDay: string | null;
}

/** Days in the range with no sheet. Today is left out (it is still open); so are closed weekdays and days before the first sheet. */
export function missingDays(i: MissingInput): string[] {
  if (!i.firstDay) return [];
  const start = Math.max(toMs(i.from), toMs(i.firstDay));
  const end = Math.min(toMs(i.to), toMs(i.today) - DAY_MS);
  const out: string[] = [];
  for (let t = start; t <= end; t += DAY_MS) {
    const day = toIso(t);
    if (!i.have.has(day) && !i.closedWeekdays.has(new Date(t).getUTCDay())) out.push(day);
  }
  return out;
}

/** "0,6" -> {0, 6}. Anything that is not a day number 0 to 6 is ignored. */
export function parseWeekdays(raw: string | undefined): Set<number> {
  const days = (raw ?? "").split(",").map((s) => s.trim()).filter((s) => /^[0-6]$/.test(s)).map(Number);
  return new Set(days);
}
