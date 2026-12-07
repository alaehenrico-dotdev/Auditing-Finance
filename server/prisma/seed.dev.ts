import "dotenv/config";
import bcrypt from "bcryptjs";
import { Prisma, PrismaClient } from "@prisma/client";
import { mkdir } from "node:fs/promises";
import { config } from "../src/config.js";
import { computeReport, type PaymentType } from "../src/lib/reportMath.js";
import { writeProof } from "../src/lib/proofStore.js";

const prisma = new PrismaClient();
const PASSWORD = "dev-password-1";

type Status = "DRAFT" | "PUBLISHED" | "APPROVED" | "RETURNED";
type Expense = { name: string; category: "GAS" | "SUPPLIES" | "FARE" | "FOOD" | "ALLOWANCE" | "OTHER"; amount: string; liquidated?: string; returnedExcess?: string; items?: string; remarks?: string; receipts?: number; done?: { returned: string; note: string } };
type Income = { name: string; area: string; vehicle: string; paymentType: PaymentType; amount: string };
type CashIn = { name: string; note: string; amount: string };
interface Sheet { daysAgo: number; status: Status; expenses: Expense[]; incomes: Income[]; cashIns?: CashIn[]; /** Opening cash of the first approved day; later days carry it forward. */ opening?: string }

const SHEETS: Sheet[] = [
  // Showcase: Done and Pending together, with items, returned excess, receipts and an overdue deadline.
  { daysAgo: 8, status: "PUBLISHED", expenses: [
    { name: "MARIA ALLOWANCE", category: "ALLOWANCE", amount: "6000.00", receipts: 2, done: { returned: "500.00", note: "Fare 1500.00 · Food 2000.00 · Supplies 2000.00" } },
    { name: "OFFICE SUPPLIES", category: "SUPPLIES", amount: "3200.00", receipts: 1, done: { returned: "0.00", note: "Paper 1200.00 · Ink 1500.00 · Folders 500.00" } },
    { name: "JUN ALLOWANCE", category: "ALLOWANCE", amount: "4500.00", liquidated: "2800.00", returnedExcess: "700.00", items: "Fare 1300.00 · Food 1500.00", remarks: "Balance of fare to follow", receipts: 1 },
    { name: "TRUCK REPAIR", category: "OTHER", amount: "8000.00", liquidated: "3500.00", items: "Parts 2500.00 · Labor 1000.00", remarks: "Waiting for the final invoice", receipts: 2 },
    { name: "COURIER FEE", category: "FARE", amount: "900.00", liquidated: "700.00", returnedExcess: "200.00", items: "Courier 700.00", receipts: 1 },
    { name: "NEW HIRE KIT", category: "OTHER", amount: "1500.00" },
  ], incomes: [{ name: "ROUTE 1", area: "Cavite", vehicle: "Van 1", paymentType: "CASH", amount: "14000.00" }, { name: "ROUTE 2", area: "Laguna", vehicle: "Van 2", paymentType: "GCASH", amount: "5200.00" }] },
  // Every expense is Done and liquidated with several items each, to show the full breakdown.
  { daysAgo: 7, status: "APPROVED", opening: "10000.00", cashIns: [{ name: "Admin float", note: "Morning change fund", amount: "5000.00" }], expenses: [
    { name: "KUYA ROY ALLOWANCE", category: "ALLOWANCE", amount: "5000.00", done: { returned: "300.00", note: "Fare 1200.00 · Food 1500.00 · Supplies 2000.00" } },
    { name: "WAREHOUSE SUPPLIES", category: "SUPPLIES", amount: "4500.00", done: { returned: "0.00", note: "Packaging 2100.00 · Tape 650.00 · Labels 900.00 · Gloves 850.00" } },
    { name: "VAN 2 TRIP", category: "GAS", amount: "3500.00", done: { returned: "150.00", note: "Diesel 2800.00 · Toll 550.00" } },
    { name: "LALAMOVE FEE", category: "FARE", amount: "1200.00", done: { returned: "0.00", note: "Lalamove 900.00 · Waiting fee 300.00" } },
  ], incomes: [{ name: "ROUTE 1", area: "Cavite", vehicle: "Van 1", paymentType: "CASH", amount: "18200.00" }, { name: "ROUTE 2", area: "Laguna", vehicle: "Van 2", paymentType: "GCASH", amount: "7500.00" }, { name: "ROUTE 3", area: "Batangas", vehicle: "Van 3", paymentType: "CASH", amount: "11300.00" }] },
  { daysAgo: 6, status: "APPROVED", expenses: [{ name: "EMERSON", category: "ALLOWANCE", amount: "3000.00", done: { returned: "250.00", note: "Cash advance 1500.00 · Supplies 1250.00" } }, { name: "DELIVERY GAS", category: "GAS", amount: "1800.00", done: { returned: "0.00", note: "Gas 1800.00" } }], incomes: [{ name: "ROUTE 1", area: "Cavite", vehicle: "Van 1", paymentType: "CASH", amount: "12500.00" }, { name: "ROUTE 2", area: "Laguna", vehicle: "Van 2", paymentType: "GCASH", amount: "6400.00" }] },
  { daysAgo: 5, status: "APPROVED", expenses: [{ name: "IMP", category: "SUPPLIES", amount: "2200.00", done: { returned: "120.00", note: "Supplies 2080.00" } }, { name: "LALAMOVE FEE", category: "FARE", amount: "870.00", liquidated: "500.00", returnedExcess: "200.00", items: "Fare 300.00 · Waiting fee 200.00" }], incomes: [{ name: "ROUTE 1", area: "Cavite", vehicle: "Van 1", paymentType: "CASH", amount: "9800.00" }, { name: "SARI-SARI", area: "Manila", vehicle: "Van 3", paymentType: "CREDIT", amount: "3100.00" }] },
  { daysAgo: 4, status: "RETURNED", expenses: [{ name: "ARA ALLOWANCE", category: "ALLOWANCE", amount: "4000.00" }, { name: "PARCEL SIR RON", category: "OTHER", amount: "279.00" }], incomes: [{ name: "ROUTE 2", area: "Laguna", vehicle: "Van 2", paymentType: "CASH", amount: "7200.00" }] },
  { daysAgo: 3, status: "PUBLISHED", cashIns: [{ name: "Top-up from admin", note: "For route 1 allowances", amount: "3000.00" }], expenses: [{ name: "EDMUND ALLOWANCE", category: "FOOD", amount: "2500.00", liquidated: "1900.00", returnedExcess: "400.00", items: "Food 1100.00 · Fare 800.00" }, { name: "PANDAY ALLOWANCE", category: "SUPPLIES", amount: "7000.00", liquidated: "7000.00", items: "Supplies 4200.00 · Packaging 2800.00" }], incomes: [{ name: "ROUTE 1", area: "Cavite", vehicle: "Van 1", paymentType: "CASH", amount: "15300.00" }, { name: "BANK DEPOSIT", area: "Makati", vehicle: "Van 3", paymentType: "BANK", amount: "8000.00" }] },
  { daysAgo: 2, status: "PUBLISHED", expenses: [{ name: "ATE GLADYS ALLOWANCE", category: "OTHER", amount: "3000.00" }, { name: "DELIVERY ALLOWANCE", category: "OTHER", amount: "2000.00", liquidated: "750.00", returnedExcess: "500.00", items: "Fare 450.00 · Food 300.00" }], incomes: [{ name: "ROUTE 2", area: "Laguna", vehicle: "Van 2", paymentType: "CASH", amount: "10450.00" }] },
  { daysAgo: 1, status: "DRAFT", expenses: [{ name: "PANDAY ALLOWANCE", category: "OTHER", amount: "3880.00" }], incomes: [{ name: "ROUTE 1", area: "Cavite", vehicle: "Van 1", paymentType: "CASH", amount: "5600.00" }] },
  // Opened and never filled in: the encoder's "My sheets" list leaves it out.
  { daysAgo: 0, status: "DRAFT", expenses: [], incomes: [] },
];

const day = (daysAgo: number) => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d;
};

function assertSafeToSeed() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.NODE_ENV === "production" || !/@(127\.0\.0\.1|localhost)[:/]/.test(url)) {
    throw new Error("Refusing to load demo data: DATABASE_URL must point at a local database.");
  }
}

// Days where the admin received less than expected, to show the automatic note.
const SHORT_BY: Record<number, string> = { 5: "300.00" };

/** Walks the sheets oldest first: each takes the previous approved day's received cash as its starting cash. */
async function chainCash() {
  const shortDays = new Map(Object.entries(SHORT_BY).map(([ago, by]) => [day(Number(ago)).toISOString().slice(0, 10), by]));
  // The first approved day keeps the opening cash it was given; every later day starts from the day before.
  let closing: Prisma.Decimal | null = null;
  for (const r of await prisma.report.findMany({ orderBy: { reportDate: "asc" } })) {
    const opening: Prisma.Decimal = closing ?? r.allowance;
    const cashIn = (await prisma.cashInLine.aggregate({ where: { reportId: r.id }, _sum: { amount: true } }))._sum.amount ?? new Prisma.Decimal(0);
    const moneyRemit = opening.plus(r.cashBenta).plus(cashIn).minus(r.totalGastos).plus(r.totalRemitted);
    const short = shortDays.get(r.reportDate.toISOString().slice(0, 10));
    const receivedCash = r.status === "APPROVED" ? moneyRemit.minus(short ?? 0) : null;
    await prisma.report.update({ where: { id: r.id }, data: { allowance: opening, cashIn, moneyRemit, receivedCash } });
    if (receivedCash) closing = receivedCash;
  }
}

async function main() {
  assertSafeToSeed();
  // Safe to run again: a demo day that already has a sheet is skipped, so nothing existing is changed.
  const taken = new Set((await prisma.report.findMany({ select: { reportDate: true } })).map((r) => r.reportDate.toISOString().slice(0, 10)));
  const sheets = SHEETS.filter((s) => !taken.has(day(s.daysAgo).toISOString().slice(0, 10)));
  if (sheets.length === 0) {
    await chainCash();
    return void console.log("Every demo day already has a sheet. Nothing to add.");
  }

  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const user = (username: string, name: string, role: "ADMIN" | "ENCODER") =>
    prisma.user.upsert({ where: { username }, update: { passwordHash, mustChangePassword: false }, create: { username, name, role, passwordHash } });
  const admin = await user("admin", "Admin", "ADMIN");
  const encoder = await user("encoder", "Encoder", "ENCODER");

  const slipCount = sheets.flatMap((s) => s.expenses).filter((e) => e.done).length;
  const batch = await prisma.slipBatch.create({ data: { count: slipCount + 8, createdById: admin.id, slips: { create: Array.from({ length: slipCount + 8 }, () => ({})) } }, include: { slips: true } });
  const slips = batch.slips.slice(0, slipCount);

  await mkdir(config.uploadDir, { recursive: true });
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  // A 1x1 picture per receipt: enough for the count and the preview to work.
  const receiptsFor = async (n: number) => Promise.all(Array.from({ length: n }, async (_, k) => {
    const w = await writeProof(PNG, { mime: "image/png", ext: "png" });
    return { originalName: `receipt-${k + 1}.png`, storedName: w.storedName, mime: "image/png", size: PNG.length, sha256: w.sha256, uploadedById: encoder.id };
  }));

  for (const s of sheets) {
    const proofs = await Promise.all(s.expenses.map((e) => receiptsFor(e.receipts ?? 0)));
    const date = day(s.daysAgo);
    const t = computeReport({
      allowance: s.opening ?? "0",
      cashIns: s.cashIns ?? [],
      incomes: s.incomes,
      expenses: s.expenses,
      returned: s.expenses.filter((e) => e.done).map((e) => ({ amount: e.done!.returned })),
    });
    const approved = s.status === "APPROVED";
    const sent = s.status !== "DRAFT";
    const report = await prisma.report.create({
      data: {
        reportDate: date, status: s.status, branch: s.expenses.length ? "Main" : null, preparedById: encoder.id,
        totalBenta: t.totalBenta, cashBenta: t.cashBenta, nonCashBenta: t.nonCashBenta,
        allowance: s.opening ?? 0, cashIn: t.cashIn,
        totalGastos: t.totalGastos, moneyRemit: t.moneyRemit, totalRemitted: t.totalRemitted,
        publishedAt: sent ? date : null,
        approvedById: approved ? admin.id : null, approvedAt: approved ? date : null,
        returnedById: s.status === "RETURNED" ? admin.id : null, returnedAt: s.status === "RETURNED" ? date : null,
        returnReason: s.status === "RETURNED" ? "Please attach the receipt for the parcel fee." : null,
        expenses: {
          create: s.expenses.map((e, i) => {
            const slip = e.done ? slips.shift() : undefined;
            const amount = new Prisma.Decimal(e.amount);
            return {
              lineNo: i + 1, name: e.name, category: e.category, amount, lineDate: date,
              status: e.done ? "DONE" : "PENDING",
              returnedAmount: e.done?.returned ?? 0,
              liquidatedAmount: e.done ? amount.minus(e.done.returned) : e.liquidated ?? 0,
              returnedExcess: e.done?.returned ?? e.returnedExcess ?? 0,
              returnNote: e.done?.note ?? e.items ?? null, liquidationRemarks: e.remarks ?? null,
              progressAt: e.items ? date : null, progressById: e.items ? encoder.id : null,
              proofs: { create: proofs[i] },
              settledAt: e.done ? date : null, settledById: e.done ? encoder.id : null, slipId: slip?.id ?? null,
            };
          }),
        },
        cashIns: { create: (s.cashIns ?? []).map((c, i) => ({ lineNo: i + 1, source: c.name, note: c.note, amount: c.amount })) },
        incomes: { create: s.incomes.map((n, i) => ({ lineNo: i + 1, lineDate: date, ...n })) },
      },
    });
    await prisma.auditLog.create({ data: { userId: encoder.id, action: "CREATE", entity: "Report", entityId: report.id, detail: JSON.stringify({ demo: true }) } });
  }

  await chainCash();
  console.log(`Demo data loaded: ${sheets.length} sheets.`);
  console.log(`Sign in as admin or encoder with password: ${PASSWORD}`);
}

main().finally(() => prisma.$disconnect());
