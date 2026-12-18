import { toCents } from "./money";
import type { ExpenseLine } from "../types";

export interface LiquidationItem { label: string; cents: number }
export interface Liquidation {
  given: number;
  spent: number;
  sukli: number;
  /** What the person spent beyond what was given (the company owes it). */
  owed: number;
  /** What was spent, item by item, when the note holds them ("Fare 50.00 · Food 120.00"). Empty for an older free-text note. */
  items: LiquidationItem[];
  /** An older note that is not a list of items, shown as it is. */
  text: string;
}

/** Splits the note the Mark done dialog writes back into its items. Anything else is returned as plain text. */
export function parseItems(note: string): { items: LiquidationItem[]; text: string } {
  const parts = note.split(" · ").map((p) => p.trim()).filter(Boolean);
  const items: LiquidationItem[] = [];
  for (const p of parts) {
    const m = /^(.*\S)\s+(\d+\.\d{2})$/.exec(p);
    if (!m) return { items: [], text: note };
    items.push({ label: m[1], cents: toCents(m[2]) });
  }
  return { items, text: "" };
}

/** Given, spent and sukli of a Done expense. Spent is what was given minus what came back, plus any overspend. */
export function liquidationOf(l: Pick<ExpenseLine, "amount" | "returnedAmount" | "returnNote" | "owed">): Liquidation {
  const given = toCents(l.amount);
  const sukli = toCents(l.returnedAmount);
  const owed = toCents(l.owed ?? "0");
  return { given, sukli, owed, spent: Math.max(0, given - sukli) + owed, ...parseItems(l.returnNote ?? "") };
}

/** The same figures for any expense: the final ones once Done, what was saved so far while Pending. */
export function accountedFor(l: Pick<ExpenseLine, "amount" | "status" | "returnedAmount" | "returnedExcess" | "liquidatedAmount" | "returnNote" | "owed">): Liquidation {
  if (l.status === "DONE") return liquidationOf(l);
  return { given: toCents(l.amount), sukli: toCents(l.returnedExcess), owed: 0, spent: toCents(l.liquidatedAmount), ...parseItems(l.returnNote ?? "") };
}
