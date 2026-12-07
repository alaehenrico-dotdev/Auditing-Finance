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
