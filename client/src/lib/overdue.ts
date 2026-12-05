/**
 * Liquidation deadline for a Nagastos request: the person has this many days after the money was released to report
 * what was spent and return the sukli. Worked out from the line's date, so nothing is stored. Change it with
 * VITE_LIQUIDATION_DAYS when building the client.
 */
const parsed = Number(import.meta.env.VITE_LIQUIDATION_DAYS);
export const LIQUIDATION_DAYS = Number.isInteger(parsed) && parsed > 0 ? parsed : 5;

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Lines dated before this day are overdue (today minus the deadline). */
export function overdueBefore(now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - LIQUIDATION_DAYS);
  return iso(d);
}

export type DueKind = "ok" | "soon" | "due" | "late";
export interface DueState { kind: DueKind; text: string; days: number }

/** Where a pending line stands against its deadline. `date` is YYYY-MM-DD, the day the money was released. */
export function dueState(date: string, now = new Date()): DueState {
  const [y, m, d] = date.split("-").map(Number);
  const given = new Date(y, (m ?? 1) - 1, d ?? 1);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const age = Math.max(0, Math.round((today.getTime() - given.getTime()) / 86_400_000));
  const left = LIQUIDATION_DAYS - age;
  if (left < 0) return { kind: "late", days: -left, text: `Overdue ${-left} day${left === -1 ? "" : "s"}` };
  if (left === 0) return { kind: "due", days: 0, text: "Due today" };
  if (left === 1) return { kind: "soon", days: 1, text: "Due tomorrow" };
  return { kind: "ok", days: left, text: `${left} days left` };
}
