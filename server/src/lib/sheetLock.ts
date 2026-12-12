import type { Prisma } from "@prisma/client";

/**
 * Takes the sheet's row first, inside the transaction. A save, a withdrawal, a deposit, a Mark done and an approval each
 * read the sheet's stored figures and write them back, so they must queue behind one another or one overwrites another.
 */
export const lockSheet = (tx: Prisma.TransactionClient, id: number) => tx.$queryRaw`SELECT id FROM Report WHERE id = ${id} FOR UPDATE`;
