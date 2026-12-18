import { Prisma } from "@prisma/client";
import { audit } from "./audit.js";
import { LineError } from "./lineDiff.js";

export interface RemovedExpense { id: number; name: string; amount: Prisma.Decimal }
interface Receipt { expenseLineId: number | null; originalName: string; sha256: string }

/** What the audit row keeps of an expense removed together with its receipts: its name and amount, and each file's name and checksum. */
export function removedExpenseDetail(line: RemovedExpense, receipts: Receipt[]) {
  return {
    kind: "expense", name: line.name, amount: line.amount.toFixed(2), removedExpense: true, removed: receipts.length,
    files: receipts.slice(0, 10).map((p) => `${p.originalName} (sha256 ${p.sha256.slice(0, 12)})`),
  };
}

/**
 * Removes Pending expense lines (a wrong encode) together with their receipts, the same choice the encoder already has for a sale.
 * The receipt rows go inside the caller's transaction; the returned stored names are the files to unlink once it has committed.
 * Done lines never get here (the save plan refuses them), and a line that cash was paid back against stays, so that record is not orphaned.
 */
export async function removeExpenseLines(tx: Prisma.TransactionClient, userId: number, reportId: number, lines: RemovedExpense[]): Promise<string[]> {
  if (lines.length === 0) return [];
  const ids = lines.map((l) => l.id);
  if ((await tx.withdrawal.count({ where: { expenseLineId: { in: ids } } })) > 0) throw new LineError("Cash was paid back against this expense, so it cannot be removed.");
  const receipts = await tx.proofFile.findMany({ where: { expenseLineId: { in: ids } }, select: { id: true, expenseLineId: true, originalName: true, storedName: true, sha256: true } });
  if (receipts.length) {
    await tx.proofFile.deleteMany({ where: { id: { in: receipts.map((p) => p.id) } } });
    for (const line of lines) {
      const own = receipts.filter((p) => p.expenseLineId === line.id);
      if (own.length) await audit(tx, userId, "RECEIPT", reportId, removedExpenseDetail(line, own));
    }
  }
  // A phone-upload link made for a line dies with it (it is only a short-lived key).
  await tx.captureToken.deleteMany({ where: { expenseLineId: { in: ids } } });
  await tx.expenseLine.deleteMany({ where: { id: { in: ids } } });
  return receipts.map((p) => p.storedName);
}
