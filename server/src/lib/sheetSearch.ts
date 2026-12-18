import type { Prisma } from "@prisma/client";
import { parseSlipNumber } from "./slipNumber.js";

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_TERM = 60;

const asDate = (s: string) => {
  const d = new Date(`${s}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? d : null;
};

/**
 * What one search box finds on a sheet: the preparer, remarks, a sale's name, area, vehicle or reference, an expense's name or
 * receipt number, the file name of a receipt photo, a slip number (SL-000123 or PN-000123) or an exact date (2026-12-18).
 * Returns null for an empty box.
 */
export function sheetSearch(raw: string | undefined): Prisma.ReportWhereInput | null {
  const q = (raw ?? "").trim().slice(0, MAX_TERM);
  if (!q) return null;
  const has = { contains: q };
  const any: Prisma.ReportWhereInput[] = [
    { remarks: has },
    { preparedBy: { name: has } },
    { incomes: { some: { OR: [{ name: has }, { area: has }, { vehicle: has }, { ref: has }, { proofs: { some: { originalName: has, removedAt: null } } }] } } },
    { expenses: { some: { OR: [{ name: has }, { receiptNo: has }, { proofs: { some: { originalName: has, removedAt: null } } }] } } },
  ];
  const day = ISO_DAY.test(q) ? asDate(q) : null;
  if (day) any.push({ reportDate: day });
  const slip = parseSlipNumber(q);
  if (slip !== null) {
    // The prefix says which kind of slip was typed; a bare number may be either.
    const kind = /^\s*pn/i.test(q) ? "PUMASOK" : /^\s*sl/i.test(q) ? "CASH_ADVANCE" : null;
    const slipIs = { id: slip, ...(kind ? { batch: { kind } } : {}) } satisfies Prisma.SlipWhereInput;
    any.push({ expenses: { some: { slip: slipIs } } }, { incomes: { some: { slip: slipIs } } });
  }
  return { OR: any };
}

/** Sheet dates from and to (both included). A date that does not exist is ignored. */
export function dateRange(from: string | undefined, to: string | undefined): Prisma.ReportWhereInput | null {
  const gte = from ? asDate(from) : null;
  const lte = to ? asDate(to) : null;
  if (!gte && !lte) return null;
  return { reportDate: { ...(gte ? { gte } : {}), ...(lte ? { lte } : {}) } };
}
