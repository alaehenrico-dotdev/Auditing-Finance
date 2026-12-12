import { Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { formatSlip, type SlipKind } from "../lib/slipNumber.js";
import { requireAuth, requireRole, wrap } from "../middleware/auth.js";
import { requirePasswordChanged } from "../middleware/passwordGate.js";

export const slipsRouter = Router();
slipsRouter.use(requireAuth, requirePasswordChanged);

const num = (v: unknown, d: number) => (typeof v === "string" && /^\d+$/.test(v) ? Number(v) : d);

// One print run is whole A4 sheets of 8, at most 10 sheets.
const batchBody = z.object({
  kind: z.enum(["CASH_ADVANCE", "PUMASOK"]).default("CASH_ADVANCE"),
  count: z.number().int().min(8).max(80).refine((n) => n % 8 === 0, "Slips are printed 8 to a sheet, so choose a multiple of 8."),
});

/** ?kind=pumasok picks the Pumasok na Pera slips; anything else is the cash advance slips (the original ones). */
const kindOf = (q: unknown): SlipKind => (q === "pumasok" || q === "PUMASOK" ? "PUMASOK" : "CASH_ADVANCE");

/** A slip counts as used once an expense (cash advance) or a sale (Pumasok na Pera) holds it. */
const unused = { expense: null, income: null } satisfies Prisma.SlipWhereInput;
const usedBy = { OR: [{ expense: { isNot: null } }, { income: { isNot: null } }] } satisfies Prisma.SlipWhereInput;
const reportPick = { select: { id: true, reportDate: true, status: true, preparedById: true } } as const;

const slipDto = (s: { id: number; batchId: number; createdAt: Date }, kind: SlipKind) => ({
  id: s.id,
  number: formatSlip(s.id, kind),
  batchId: s.batchId,
  createdAt: s.createdAt.toISOString(),
});

/** ?kind=cash|pumasok and ?status=open (not used yet, oldest first: what the pickers show) | used | all. */
slipsRouter.get("/", wrap(async (req, res) => {
  const status = req.query.status === "used" || req.query.status === "all" ? req.query.status : "open";
  const kind = kindOf(req.query.kind);
  const where: Prisma.SlipWhereInput = { batch: { kind }, ...(status === "open" ? unused : status === "used" ? usedBy : {}) };
  const take = Math.min(200, Math.max(1, num(req.query.limit, 50)));
  const skip = num(req.query.offset, 0);
  const u = req.user!;
  const [rows, total] = await Promise.all([
    prisma.slip.findMany({
      where, skip, take, orderBy: { id: status === "used" ? "desc" : "asc" },
      include: {
        expense: { select: { name: true, amount: true, settledAt: true, report: reportPick } },
        income: { select: { name: true, amount: true, settledAt: true, report: reportPick } },
      },
    }),
    prisma.slip.count({ where }),
  ]);
  res.json({
    total,
    slips: rows.map((s) => {
      const e = s.expense ?? s.income;
      // Who may see which sheet is the same rule as everywhere else: encoders their own, admins anything past draft.
      const visible = e && (u.role === "ADMIN" ? e.report.status !== "DRAFT" : e.report.preparedById === u.id);
      return {
        ...slipDto(s, kind),
        used: e !== null,
        usedFor: visible && e
          ? { reportId: e.report.id, reportDate: e.report.reportDate.toISOString().slice(0, 10), name: e.name, amount: e.amount.toFixed(2), settledAt: e.settledAt?.toISOString() ?? null }
          : null,
      };
    }),
  });
}));

/** Just the numbers of the unused slips (lowest first), so the sheet can match what is typed instantly. */
slipsRouter.get("/available", wrap(async (_req, res) => {
  const rows = await prisma.slip.findMany({ where: { ...unused, batch: { kind: kindOf(_req.query.kind) } }, select: { id: true }, orderBy: { id: "asc" }, take: 5000 });
  res.json({ ids: rows.map((r) => r.id) });
}));

slipsRouter.get("/batches", wrap(async (req, res) => {
  const kind = kindOf(req.query.kind);
  const take = Math.min(50, Math.max(1, num(req.query.limit, 10)));
  const skip = num(req.query.offset, 0);
  const [rows, total] = await Promise.all([
    prisma.slipBatch.findMany({
      where: { kind }, orderBy: { id: "desc" }, skip, take,
      include: { createdBy: { select: { id: true, name: true } }, printedBy: { select: { name: true } }, slips: { select: { id: true, expense: { select: { id: true } }, income: { select: { id: true } } } } },
    }),
    prisma.slipBatch.count({ where: { kind } }),
  ]);
  res.json({
    total,
    batches: rows.map((b) => {
      const ids = b.slips.map((s) => s.id);
      return {
        id: b.id, count: b.count, createdAt: b.createdAt.toISOString(), createdBy: b.createdBy,
        from: formatSlip(Math.min(...ids), kind), to: formatSlip(Math.max(...ids), kind),
        used: b.slips.filter((s) => s.expense || s.income).length,
        printCount: b.printCount, printedAt: b.printedAt?.toISOString() ?? null, printedBy: b.printedBy?.name ?? null,
      };
    }),
  });
}));

slipsRouter.get("/batches/:id", wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return void res.status(400).json({ error: "Bad batch id." });
  const b = await prisma.slipBatch.findUnique({ where: { id }, include: { createdBy: { select: { name: true } }, printedBy: { select: { name: true } }, slips: { orderBy: { id: "asc" }, include: { expense: { select: { id: true } }, income: { select: { id: true } } } } } });
  if (!b) return void res.status(404).json({ error: "Batch not found." });
  res.json({ batch: { id: b.id, kind: b.kind, count: b.count, createdAt: b.createdAt.toISOString(), createdBy: b.createdBy.name, slips: b.slips.map((s) => slipDto(s, b.kind)),
    used: b.slips.filter((x) => x.expense || x.income).length, printCount: b.printCount, printedAt: b.printedAt?.toISOString() ?? null, printedBy: b.printedBy?.name ?? null } });
}));

/** Generates a batch of numbered slips and records who did it. The numbers are final the moment this returns. */
slipsRouter.post("/batches", requireRole("ENCODER"), wrap(async (req, res) => {
  const body = batchBody.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: body.error.issues[0].message });
  const userId = req.user!.id;
  const batch = await prisma.$transaction(async (tx) => {
    const { kind } = body.data;
    const b = await tx.slipBatch.create({ data: { kind, count: body.data.count, createdById: userId } });
    await tx.slip.createMany({ data: Array.from({ length: body.data.count }, () => ({ batchId: b.id })) });
    const slips = await tx.slip.findMany({ where: { batchId: b.id }, orderBy: { id: "asc" } });
    await tx.auditLog.create({
      data: {
        userId, action: "GENERATE_SLIPS", entity: "SlipBatch", entityId: b.id,
        detail: JSON.stringify({ kind, count: slips.length, from: formatSlip(slips[0].id, kind), to: formatSlip(slips[slips.length - 1].id, kind) }),
      },
    });
    return { id: b.id, kind, count: b.count, createdAt: b.createdAt.toISOString(), slips: slips.map((s) => slipDto(s, kind)) };
  });
  res.status(201).json({ batch });
}));

const printBody = z.object({ reason: z.string().trim().max(191).optional() });

/**
 * Called when the person presses Print. The first time marks the batch printed. Every later time is a reprint: it needs a
 * reason, is counted, and is written to the audit trail, so two paper copies of one number never happen silently.
 */
slipsRouter.post("/batches/:id/print", requireRole("ENCODER"), wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return void res.status(400).json({ error: "Bad batch id." });
  const body = printBody.safeParse(req.body ?? {});
  if (!body.success) return void res.status(400).json({ error: "The reason is too long." });
  const userId = req.user!.id;
  const out = await prisma.$transaction(async (tx) => {
    const b = await tx.slipBatch.findUnique({ where: { id }, select: { id: true, slips: { select: { id: true, expense: { select: { id: true } }, income: { select: { id: true } } } } } });
    if (!b) return { status: 404 as const, error: "Batch not found." };
    const used = b.slips.filter((s) => s.expense || s.income).length;
    // The first print claims the batch atomically, so two tabs pressing Print at once cannot both count as the first.
    const first = await tx.slipBatch.updateMany({ where: { id, printedAt: null }, data: { printedAt: new Date(), printedById: userId, printCount: 1 } });
    if (first.count === 1) {
      await tx.auditLog.create({ data: { userId, action: "PRINT_SLIPS", entity: "SlipBatch", entityId: id, detail: JSON.stringify({ count: b.slips.length }) } });
      return { status: 200 as const, printCount: 1, used };
    }
    const reason = body.data.reason ?? "";
    if (reason.length < 3) return { status: 400 as const, error: "This batch was already printed. Give a reason to print it again." };
    const upd = await tx.slipBatch.update({ where: { id }, data: { printCount: { increment: 1 } }, select: { printCount: true } });
    await tx.auditLog.create({ data: { userId, action: "REPRINT_SLIPS", entity: "SlipBatch", entityId: id, detail: JSON.stringify({ reason, copy: upd.printCount, alreadyUsed: used }) } });
    return { status: 200 as const, printCount: upd.printCount, used };
  });
  if (out.status !== 200) return void res.status(out.status).json({ error: out.error });
  res.json({ printCount: out.printCount, used: out.used });
}));
