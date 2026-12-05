import { dueState } from "./lib/overdue";

/** "5 days left" / "Due today" / "Overdue 2 days" for a Pending line. `date` is the day the money was released. */
export function DueBadge({ date }: { date: string }) {
  const s = dueState(date);
  return <span className={`due due-${s.kind}`} title="Days left to liquidate: report what was spent and return the sukli">{s.text}</span>;
}
