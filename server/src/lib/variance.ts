import { Prisma } from "@prisma/client";

const peso = (d: Prisma.Decimal) => `₱ ${d.abs().toFixed(2)}`;

/** The automatic explanation printed with a difference between the expected and the received cash. */
export function varianceNote(expected: Prisma.Decimal.Value, received: Prisma.Decimal.Value, pending: Prisma.Decimal.Value): string {
  const diff = new Prisma.Decimal(received).minus(expected);
  if (diff.isZero()) return "Received matches expected.";
  const pend = new Prisma.Decimal(pending);
  const head = diff.isNegative() ? `Short by ${peso(diff)}.` : `Over by ${peso(diff)}.`;
  return pend.gt(0) ? `${head} ${peso(pend)} of expenses are still Pending (not yet remitted).` : head;
}
