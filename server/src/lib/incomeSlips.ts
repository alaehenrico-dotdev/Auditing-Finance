import type { Prisma } from "@prisma/client";
import { LineError } from "./lineDiff.js";
import { formatSlip, parseSlipNumber } from "./slipNumber.js";

/**
 * Turns the slip numbers typed on a sheet's sales into slip ids (null where none was typed), checking that each is a real,
 * unused Pumasok na Pera slip. A slip held by one of this sheet's own lines counts as free: the save moves it.
 */
export async function resolveIncomeSlips(
  tx: Prisma.TransactionClient,
  lines: { slip: string }[],
  ownLineIds: number[],
): Promise<(number | null)[]> {
  const wanted = lines.map((l) => {
    if (l.slip.trim() === "") return null;
    const id = parseSlipNumber(l.slip);
    if (id === null) throw new LineError("Enter the number printed on the Pumasok na Pera slip, for example PN-000123.", 400);
    return id;
  });
  const ids = wanted.filter((id): id is number => id !== null);
  const dupe = ids.find((id, i) => ids.indexOf(id) !== i);
  if (dupe !== undefined) throw new LineError(`Slip ${formatSlip(dupe, "PUMASOK")} is typed on two sales.`, 400);
  if (!ids.length) return wanted;

  const found = await tx.slip.findMany({ where: { id: { in: ids } }, include: { batch: { select: { kind: true } }, income: { select: { id: true } } } });
  const byId = new Map(found.map((s) => [s.id, s]));
  for (const id of ids) {
    const slip = byId.get(id);
    if (!slip) throw new LineError(`Slip ${formatSlip(id, "PUMASOK")} does not exist.`, 400);
    if (slip.batch.kind !== "PUMASOK") throw new LineError(`Slip ${formatSlip(id)} is a cash advance slip, not a Pumasok na Pera slip.`, 400);
    if (slip.income && !ownLineIds.includes(slip.income.id)) throw new LineError(`Slip ${formatSlip(id, "PUMASOK")} was already used on another sale.`);
  }
  return wanted;
}
