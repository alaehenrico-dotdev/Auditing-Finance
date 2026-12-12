import { Router } from "express";
import { prisma } from "../db.js";
import { exportFileName } from "../lib/exportCsv.js";
import { sheetsPdf } from "../lib/exportPdf.js";
import { toDto } from "../lib/reportDto.js";
import { requireAuth, wrap } from "../middleware/auth.js";
import { requirePasswordChanged } from "../middleware/passwordGate.js";
import { loadVisible } from "./sheetAccess.js";

/** Whoever can see a sheet can export it as a PDF; each export is kept in the Exports history with who made it and when. */
export const sheetPdfRouter = Router();
sheetPdfRouter.use(requireAuth, requirePasswordChanged);

sheetPdfRouter.post("/:id/pdf", wrap(async (req, res) => {
  const r = await loadVisible(req, res);
  if (!r) return;
  const day = r.reportDate.toISOString().slice(0, 10);
  const pdf = await sheetsPdf([toDto(r)]);
  const fileName = exportFileName("pdf", day, day);
  await prisma.$transaction(async (tx) => {
    const file = await tx.exportFile.create({
      data: { kind: "pdf", fromDate: r.reportDate, toDate: r.reportDate, fileName, rowCount: 1, size: pdf.length, content: pdf.toString("base64"), createdById: req.user!.id },
      select: { id: true },
    });
    await tx.auditLog.create({ data: { userId: req.user!.id, action: "EXPORT_PDF", entity: "Report", entityId: r.id, detail: JSON.stringify({ export: file.id, status: r.status }) } });
  });
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  res.type("application/pdf").send(pdf);
}));
