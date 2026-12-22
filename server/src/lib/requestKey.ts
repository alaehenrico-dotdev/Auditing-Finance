import type { Prisma } from "@prisma/client";
import type { AuditAction } from "./audit.js";
import { LineError } from "./lineDiff.js";

/**
 * True when this person's request with this key was already recorded on the sheet: the reply got lost and the same withdrawal or
 * deposit was sent again. The key lives in the audit row written with the money, so both are saved together or not at all.
 * Call it again under the sheet lock, where two copies sent at once queue behind each other.
 */
export async function alreadyRecorded(db: { auditLog: Prisma.TransactionClient["auditLog"] }, userId: number, sheetId: number, actions: AuditAction[], key: string | undefined, amount: Prisma.Decimal): Promise<boolean> {
  if (!key) return false;
  const row = await db.auditLog.findFirst({
    where: { entity: "Report", entityId: sheetId, userId, action: { in: actions }, detail: { contains: `"requestKey":"${key}"` } },
    select: { detail: true },
  });
  if (!row) return false;
  const recorded = (JSON.parse(row.detail!) as { amount: string }).amount;
  if (recorded !== amount.toFixed(2)) throw new LineError(`₱ ${recorded} was already recorded by your first try. Reload the sheet before adding another.`);
  return true;
}
