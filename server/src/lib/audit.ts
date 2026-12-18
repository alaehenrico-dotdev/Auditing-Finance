import type { Prisma } from "@prisma/client";

export type AuditAction = "CREATE" | "SAVE" | "SETTLE" | "UNSETTLE" | "LIQUIDATE" | "PUBLISH" | "APPROVE" | "RETURN" | "REOPEN" | "RECEIPT" | "WITHDRAW" | "WITHDRAW_VOID" | "PAYBACK" | "PAYBACK_VOID" | "INCOME_DONE" | "CASH_IN" | "EXPORT_PDF" | "RESET" | "OPENING" | "DELETE_EMPTY";

/** Always written inside the same transaction as the change it describes. The table is append-only. */
export function audit(
  tx: Prisma.TransactionClient,
  userId: number,
  action: AuditAction,
  reportId: number,
  detail?: unknown,
) {
  return tx.auditLog.create({
    data: { userId, action, entity: "Report", entityId: reportId, detail: detail === undefined ? null : JSON.stringify(detail) },
  });
}
