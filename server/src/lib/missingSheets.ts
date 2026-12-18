import { config } from "../config.js";
import { prisma } from "../db.js";
import { manilaToday, missingDays } from "./missingDays.js";

const toDate = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** Days in the range for which nobody submitted a sheet. A draft does not count: the admin cannot see it. */
export async function findMissingDays(from: string, to: string): Promise<string[]> {
  const submitted = { status: { in: ["PUBLISHED", "APPROVED", "RETURNED"] as ("PUBLISHED" | "APPROVED" | "RETURNED")[] } };
  const [rows, first] = await Promise.all([
    prisma.report.findMany({ where: { ...submitted, reportDate: { gte: toDate(from), lte: toDate(to) } }, select: { reportDate: true } }),
    prisma.report.findFirst({ where: submitted, orderBy: { reportDate: "asc" }, select: { reportDate: true } }),
  ]);
  return missingDays({
    from, to, today: manilaToday(), closedWeekdays: config.closedWeekdays,
    have: new Set(rows.map((r) => r.reportDate.toISOString().slice(0, 10))),
    firstDay: first ? first.reportDate.toISOString().slice(0, 10) : null,
  });
}
