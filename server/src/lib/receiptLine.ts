import type { Prisma } from "@prisma/client";

/** Which line a receipt (or a phone link) belongs to. */
export const owner = (kind: string, lineId: number) => (kind === "expenses" ? { expenseLineId: lineId } : { incomeLineId: lineId });

/** Can this line take or lose a receipt right now? An expense while it is Pending, a sale while its sheet is the encoder's. Call it under the sheet lock. */
export async function takesReceipts(tx: Prisma.TransactionClient, kind: string, lineId: number): Promise<boolean> {
  const n = kind === "expenses"
    ? await tx.expenseLine.count({ where: { id: lineId, status: "PENDING" } })
    : await tx.incomeLine.count({ where: { id: lineId, report: { status: { in: ["DRAFT", "RETURNED"] } } } });
  return n === 1;
}
