import { Router, type Request } from "express";
import { prisma } from "../db.js";
import { exportFileName } from "../lib/exportCsv.js";
import { sheetsPdf } from "../lib/exportPdf.js";
import { reportInclude, toDto } from "../lib/reportDto.js";
import { periodPdfBody, periodRange } from "../lib/schemas.js";
import { requireAuth, wrap } from "../middleware/auth.js";
import { requirePasswordChanged } from "../middleware/passwordGate.js";

/**
 * A week or month of sheets, to print or export as one document. Only published and approved days are included;
 * an encoder gets their own sheets, an admin gets everyone's (never drafts).
 * Mounted before the /:id routes so "period" is never read as a sheet id.
 */
export const periodRouter = Router();
periodRouter.use(requireAuth, requirePasswordChanged);

const toDate = (s: string) => new Date(`${s}T00:00:00.000Z`);

const sheetsIn = (req: Request, from: string, to: string) =>
  prisma.report.findMany({
    where: {
      status: { in: ["PUBLISHED", "APPROVED"] }, reportDate: { gte: toDate(from), lte: toDate(to) },
      ...(req.user!.role === "ENCODER" ? { preparedById: req.user!.id } : {}),
    },
    orderBy: { reportDate: "asc" },
    include: reportInclude,
  });

periodRouter.get("/period", wrap(async (req, res) => {
  const q = periodRange.safeParse(req.query);
  if (!q.success) return void res.status(400).json({ error: q.error.issues[0]?.message ?? "Check the dates." });
  res.json({ reports: (await sheetsIn(req, q.data.from, q.data.to)).map(toDto) });
}));

periodRouter.post("/period/pdf", wrap(async (req, res) => {
  const b = periodPdfBody.safeParse(req.body);
  if (!b.success) return void res.status(400).json({ error: b.error.issues[0]?.message ?? "Check the form." });
  const sheets = await sheetsIn(req, b.data.from, b.data.to);
  if (!sheets.length) return void res.status(422).json({ error: "No published or approved sheets in that period." });
  const pdf = await sheetsPdf(sheets.map(toDto), b.data.preparedBy);
  const fileName = exportFileName("pdf", b.data.from, b.data.to);
  await prisma.$transaction(async (tx) => {
    const file = await tx.exportFile.create({
      data: { kind: "pdf", fromDate: toDate(b.data.from), toDate: toDate(b.data.to), fileName, rowCount: sheets.length, size: pdf.length, content: pdf.toString("base64"), createdById: req.user!.id },
      select: { id: true },
    });
    await tx.auditLog.create({ data: { userId: req.user!.id, action: "EXPORT", entity: "Export", entityId: file.id, detail: JSON.stringify({ kind: "pdf", from: b.data.from, to: b.data.to, rows: sheets.length, preparedBy: b.data.preparedBy }) } });
  });
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  res.type("application/pdf").send(pdf);
}));
