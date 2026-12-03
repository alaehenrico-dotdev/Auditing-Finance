import { Prisma, type ExpenseCategory } from "@prisma/client";

/** A problem with the lines the encoder sent; the route turns it into a 4xx reply. */
export class LineError extends Error {
  constructor(message: string, public status: 400 | 409 = 409) {
    super(message);
  }
}

export interface ExistingExpense {
  id: number;
  name: string;
  category: ExpenseCategory;
  receiptNo: string | null;
  amount: Prisma.Decimal;
  status: "PENDING" | "DONE";
}

export interface IncomingExpense {
  id?: number;
  name: string;
  category: ExpenseCategory;
  receiptNo: string;
  amount: string;
}

/**
 * Matches the lines in a save request to the lines already stored, so a line keeps its
 * identity (and its Pending/Done state) when the encoder edits or reorders the sheet.
 *   - a line with an id  -> update that stored line
 *   - a line without one -> new, starts as Pending
 *   - a stored line that is missing from the request -> deleted
 * A Done line is frozen: it must come back unchanged, and cannot be dropped.
 */
export function planExpenseSave(existing: ExistingExpense[], incoming: IncomingExpense[]) {
  const byId = new Map(existing.map((e) => [e.id, e]));
  const seen = new Set<number>();
  const updates: { id: number; lineNo: number; line: IncomingExpense }[] = [];
  const creates: { lineNo: number; line: IncomingExpense }[] = [];

  incoming.forEach((line, i) => {
    const lineNo = i + 1;
    if (line.id === undefined) return void creates.push({ lineNo, line });
    const stored = byId.get(line.id);
    if (!stored) throw new LineError("A line on this sheet no longer exists. Reload the page.", 409);
    if (seen.has(line.id)) throw new LineError("The same line was sent twice.", 400);
    seen.add(line.id);
    if (
      stored.status === "DONE" &&
      (stored.name !== line.name ||
        stored.category !== line.category ||
        (stored.receiptNo ?? "") !== line.receiptNo ||
        !stored.amount.equals(new Prisma.Decimal(line.amount)))
    ) {
      throw new LineError(`${stored.name}'s line is already marked Done and can no longer be changed.`);
    }
    updates.push({ id: line.id, lineNo, line });
  });

  const deleteIds = existing.filter((e) => !seen.has(e.id)).map((e) => e.id);
  const frozen = existing.find((e) => e.status === "DONE" && !seen.has(e.id));
  if (frozen) throw new LineError(`${frozen.name}'s line is already marked Done and cannot be removed.`);

  return { updates, creates, deleteIds };
}
