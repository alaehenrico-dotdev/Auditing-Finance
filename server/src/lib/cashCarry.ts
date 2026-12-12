import { Prisma } from "@prisma/client";

type Db = { report: Prisma.TransactionClient["report"] };

/**
 * What the admin confirmed receiving on the latest earlier approved sheet (its expected Money Remit for sheets
 * approved before the received amount was recorded). Null when there is no earlier approved sheet: the encoder
 * then types the opening cash once, on the first sheet.
 */
export async function previousClosing(db: Db, reportDate: Date, exceptId?: number): Promise<Prisma.Decimal | null> {
  const prev = await db.report.findFirst({
    where: { status: "APPROVED", reportDate: { lt: reportDate }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    orderBy: { reportDate: "desc" },
    select: { receivedCash: true, moneyRemit: true },
  });
  return prev ? prev.receivedCash ?? prev.moneyRemit : null;
}

export async function openingCash(db: Db, reportDate: Date, exceptId?: number): Promise<Prisma.Decimal> {
  return (await previousClosing(db, reportDate, exceptId)) ?? new Prisma.Decimal(0);
}

type Later = { status: string; reportDate: Date };

/**
 * An approved sheet stays final except for cash taken out or put in (withdraw / deposit), and only on the latest
 * approved date: its closing cash is what the next sheet starts from. Returns why that is not possible, or "".
 * `later` is every approved or published sheet dated after it.
 */
export function adjustReason(status: string, later: Later[]): string {
  if (status !== "APPROVED") return "";
  if (later.some((s) => s.status === "APPROVED")) return "Only the latest approved sheet can have cash withdrawn or deposited.";
  const published = later.find((s) => s.status === "PUBLISHED");
  if (published) return `The sheet for ${published.reportDate.toISOString().slice(0, 10)} is already published with the old starting cash. Return it first.`;
  return "";
}

export async function adjustProblem(db: Db, sheet: { id: number; status: string; reportDate: Date }): Promise<string> {
  if (sheet.status !== "APPROVED") return "";
  const later = await db.report.findMany({
    where: { reportDate: { gt: sheet.reportDate }, status: { in: ["APPROVED", "PUBLISHED"] } },
    select: { status: true, reportDate: true },
  });
  return adjustReason(sheet.status, later);
}
