import { Prisma } from "@prisma/client";

// Cannot reach, timed out, no free connection, connection closed, transaction timed out, deadlock.
const BUSY = new Set(["P1001", "P1002", "P1008", "P1017", "P2024", "P2028", "P2034"]);
// MySQL's own codes, seen when a row lock in a raw query fails: lock wait timeout and deadlock.
const BUSY_MYSQL = new Set(["1205", "1213"]);

/** The database is busy or restarting, as opposed to a fault in the request: trying again shortly is the right answer. */
export function isDbBusy(e: unknown): boolean {
  if (e instanceof Prisma.PrismaClientInitializationError) return true;
  if (!(e instanceof Prisma.PrismaClientKnownRequestError)) return false;
  return BUSY.has(e.code) || (e.code === "P2010" && BUSY_MYSQL.has(String(e.meta?.code)));
}
