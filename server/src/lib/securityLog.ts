import type { Prisma } from "@prisma/client";

export type SecurityAction = "LOGIN" | "LOGIN_FAILED" | "PASSCODE_FAILED" | "BACKUP_DOWNLOAD" | "EXPORT_DOWNLOAD";

/**
 * Who signed in, who tried and failed, and who took data out of the system, for the admin's audit log.
 * What was typed is never recorded, nor the IP address (an encoder's backup carries the audit log; addresses stay in the server log).
 */
export const securityLog = (db: Pick<Prisma.TransactionClient, "auditLog">, userId: number, action: SecurityAction, entity: "User" | "Setting" | "System" | "Export", entityId = 0, detail?: object) =>
  db.auditLog.create({ data: { userId, action, entity, entityId, detail: detail ? JSON.stringify(detail) : null } });
