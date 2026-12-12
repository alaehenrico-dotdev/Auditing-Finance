import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth, requireRole, wrap } from "../middleware/auth.js";
import { requirePasswordChanged } from "../middleware/passwordGate.js";

/** Print history of the blank no-receipt form. */
export const formPrintsRouter = Router();
formPrintsRouter.use(requireAuth, requirePasswordChanged, requireRole("ENCODER"));

const num = (v: unknown, d: number) => (typeof v === "string" && /^\d+$/.test(v) ? Number(v) : d);
const printBody = z.object({ copies: z.number().int().min(1).max(50) });

formPrintsRouter.get("/", wrap(async (req, res) => {
  const take = Math.min(50, Math.max(1, num(req.query.limit, 10)));
  const skip = num(req.query.offset, 0);
  const [rows, total] = await Promise.all([
    prisma.formPrint.findMany({ orderBy: { id: "desc" }, skip, take, include: { printedBy: { select: { name: true } } } }),
    prisma.formPrint.count(),
  ]);
  res.json({ total, prints: rows.map((p) => ({ id: p.id, copies: p.copies, at: p.createdAt.toISOString(), by: p.printedBy.name })) });
}));

/** Counts the print before the paper comes out, the same as the slips. */
formPrintsRouter.post("/", wrap(async (req, res) => {
  const body = printBody.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: "Print between 1 and 50 forms." });
  const userId = req.user!.id;
  const row = await prisma.$transaction(async (tx) => {
    const p = await tx.formPrint.create({ data: { copies: body.data.copies, printedById: userId } });
    await tx.auditLog.create({ data: { userId, action: "PRINT_FORMS", entity: "FormPrint", entityId: p.id, detail: JSON.stringify({ copies: p.copies }) } });
    return p;
  });
  res.status(201).json({ id: row.id });
}));
