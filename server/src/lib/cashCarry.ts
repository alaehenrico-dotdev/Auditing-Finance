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

export type StartingChoice = "PREVIOUS" | "MANUAL";
/** The latest earlier sheet with work on it, and the cash it ends with (received if approved, else its expected Money Remit). UNAPPROVED covers submitted, returned and in-progress sheets. */
export interface Previous { kind: "APPROVED" | "UNAPPROVED"; date: Date; amount: Prisma.Decimal }
/** CARRIED: from an approved sheet. PROVISIONAL: from an unapproved one, until it is approved. MANUAL: typed with a reason. CHOOSE: waiting for the encoder. OPEN: nothing before it, typed once. */
export type StartingMode = "CARRIED" | "PROVISIONAL" | "MANUAL" | "CHOOSE" | "OPEN";
export interface Starting { mode: StartingMode; amount: Prisma.Decimal; choice: StartingChoice | null; previous: Previous | null }

export async function previousSheet(db: Db, reportDate: Date, exceptId?: number): Promise<Previous | null> {
  const prev = await db.report.findFirst({
    where: {
      reportDate: { lt: reportDate },
      ...(exceptId ? { id: { not: exceptId } } : {}),
      // A draft with nothing on it is not a day that happened.
      OR: [{ status: { in: ["APPROVED", "PUBLISHED", "RETURNED"] } }, { status: "DRAFT", OR: [{ expenses: { some: {} } }, { incomes: { some: {} } }, { cashIns: { some: {} } }] }],
    },
    orderBy: { reportDate: "desc" },
    select: { status: true, reportDate: true, receivedCash: true, moneyRemit: true },
  });
  if (!prev) return null;
  const approved = prev.status === "APPROVED";
  return { kind: approved ? "APPROVED" : "UNAPPROVED", date: prev.reportDate, amount: approved ? prev.receivedCash ?? prev.moneyRemit : prev.moneyRemit };
}

/**
 * Where a sheet's starting cash comes from. A typed figure is kept once chosen (even after the previous sheet is approved),
 * but only while the previous sheet is still waiting for approval can the encoder ask for one. `typed` is what the sheet holds now.
 */
export function decideStarting(previous: Previous | null, wanted: StartingChoice | null, stored: StartingChoice | null, typed: Prisma.Decimal): Starting {
  const zero = new Prisma.Decimal(0);
  if (!previous) return { mode: "OPEN", amount: typed, choice: null, previous };
  if (wanted === "MANUAL" && (stored === "MANUAL" || previous.kind === "UNAPPROVED")) return { mode: "MANUAL", amount: typed, choice: "MANUAL", previous };
  if (previous.kind === "APPROVED") return { mode: "CARRIED", amount: previous.amount, choice: null, previous };
  if (wanted === "PREVIOUS") return { mode: "PROVISIONAL", amount: previous.amount, choice: "PREVIOUS", previous };
  return { mode: "CHOOSE", amount: zero, choice: null, previous };
}

export async function startingFor(db: Db, sheet: { id?: number; reportDate: Date; allowance: Prisma.Decimal; startingChoice: StartingChoice | null }, wanted: StartingChoice | null = sheet.startingChoice): Promise<Starting> {
  return decideStarting(await previousSheet(db, sheet.reportDate, sheet.id), wanted, sheet.startingChoice, sheet.allowance);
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
  if (published) return `The sheet for ${published.reportDate.toISOString().slice(0, 10)} is already submitted with the old starting cash. Return it first.`;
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

/** The audit detail for a starting-cash choice; `reason` is the encoder's note so the review list can show it. */
export function startingAudit(from: Prisma.Decimal, s: Starting, note: string | null) {
  return { choice: s.choice, from: from.toFixed(2), to: s.amount.toFixed(2), previous: s.previous?.amount.toFixed(2) ?? null, reason: note ?? "" };
}
