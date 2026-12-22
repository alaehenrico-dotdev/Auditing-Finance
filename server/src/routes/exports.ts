import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { buildRows, EXPORT_KINDS, exportFileName, toCsv } from "../lib/exportCsv.js";
import { sheetsPdf } from "../lib/exportPdf.js";
import { reportInclude, toDto } from "../lib/reportDto.js";
import { securityLog } from "../lib/securityLog.js";
import { requireAuth, requireRole, wrap } from "../middleware/auth.js";
import { requirePasswordChanged } from "../middleware/passwordGate.js";

/** Admin-only CSV export of sheets. Each file is kept as handed over, so the history can download it again. */
export const exportsRouter = Router();
exportsRouter.use(requireAuth, requirePasswordChanged, requireRole("ADMIN"));

const MAX_DAYS = 366;
const toDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-31.").refine((s) => isoDay(toDate(s)) === s, "That date does not exist.");

const createBody = z.object({ kind: z.enum(EXPORT_KINDS), from: day, to: day })
  .refine((b) => b.from <= b.to, { message: "The start date is after the end date." })
  .refine((b) => (toDate(b.to).getTime() - toDate(b.from).getTime()) / 86_400_000 < MAX_DAYS, { message: `Choose at most ${MAX_DAYS} days.` });

const listQuery = z.object({ offset: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(100).default(20) });

const summary = (e: { id: number; kind: string; fromDate: Date; toDate: Date; fileName: string; rowCount: number; size: number; createdAt: Date; createdBy: { name: string } }) => ({
  id: e.id, kind: e.kind, from: isoDay(e.fromDate), to: isoDay(e.toDate), fileName: e.fileName, rows: e.rowCount, size: e.size, at: e.createdAt.toISOString(), by: e.createdBy.name,
});
const who = { createdBy: { select: { name: true } } } as const;
const listSelect = { id: true, kind: true, fromDate: true, toDate: true, fileName: true, rowCount: true, size: true, createdAt: true, createdBy: who.createdBy } as const;

exportsRouter.get("/", wrap(async (req, res) => {
  const q = listQuery.safeParse(req.query);
  if (!q.success) return void res.status(400).json({ error: "Check the page numbers." });
  const [rows, total] = await Promise.all([
    prisma.exportFile.findMany({ select: listSelect, orderBy: { id: "desc" }, skip: q.data.offset, take: q.data.limit }),
    prisma.exportFile.count(),
  ]);
  res.json({ total, exports: rows.map(summary) });
}));

exportsRouter.post("/", wrap(async (req, res) => {
  const body = createBody.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: body.error.issues[0]?.message ?? "Check the form." });
  const { kind, from, to } = body.data;
  // Admins never see drafts, so an export leaves them out too.
  const reports = await prisma.report.findMany({
    where: { status: { not: "DRAFT" }, reportDate: { gte: toDate(from), lte: toDate(to) } },
    orderBy: { reportDate: "asc" },
    include: reportInclude,
  });
  if (!reports.length) return void res.status(422).json({ error: "No sheets between those dates." });

  const dtos = reports.map(toDto);
  const content = kind === "pdf" ? (await sheetsPdf(dtos)).toString("base64") : toCsv(buildRows(kind, dtos));
  const rowCount = kind === "pdf" ? dtos.length : content.split("\r\n").length - 2;
  const fileName = exportFileName(kind, from, to);
  const saved = await prisma.$transaction(async (tx) => {
    const file = await tx.exportFile.create({
      data: { kind, fromDate: toDate(from), toDate: toDate(to), fileName, rowCount, size: kind === "pdf" ? Buffer.from(content, "base64").length : Buffer.byteLength(content), content, createdById: req.user!.id },
      select: listSelect,
    });
    await tx.auditLog.create({ data: { userId: req.user!.id, action: "EXPORT", entity: "Export", entityId: file.id, detail: JSON.stringify({ kind, from, to, rows: file.rowCount }) } });
    return file;
  });
  res.status(201).json({ export: summary(saved) });
}));

exportsRouter.get("/:id/download", wrap(async (req, res) => {
  const id = Number(req.params.id);
  const file = Number.isInteger(id) && id > 0 && id <= 2147483647 ? await prisma.exportFile.findUnique({ where: { id } }) : null;
  if (!file) return void res.status(404).json({ error: "Export not found." });
  await securityLog(prisma, req.user!.id, "EXPORT_DOWNLOAD", "Export", file.id, { name: file.fileName });
  res.setHeader("Content-Disposition", `attachment; filename="${file.fileName}"`);
  if (file.kind === "pdf") return void res.type("application/pdf").send(Buffer.from(file.content, "base64"));
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.send(file.content);
}));
