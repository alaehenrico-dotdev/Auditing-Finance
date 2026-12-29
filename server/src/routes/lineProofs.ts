import { randomBytes } from "node:crypto";
import { Router } from "express";
import { prisma } from "../db.js";
import { audit } from "../lib/audit.js";
import { incomeDto, livePhotos } from "../lib/reportDto.js";
import { LineError } from "../lib/lineDiff.js";
import { displayName, type ProofKind } from "../lib/proofFile.js";
import { BadImage, optimizeProof } from "../lib/proofImage.js";
import { removeFiles, writeProof } from "../lib/proofStore.js";
import { readUpload, sniffUpload } from "../lib/uploadTemp.js";
import { canEdit } from "../lib/workflow.js";
import { requireRole, wrap } from "../middleware/auth.js";
import { proofUpload } from "../middleware/upload.js";
import { owner, takesReceipts } from "../lib/receiptLine.js";
import { lockSheet } from "../lib/sheetLock.js";
import { CAPTURE_MINUTES, LINE_MAX_RECEIPTS, hashToken } from "./capture.js";
import { denied, fail, loadVisible } from "./sheetAccess.js";

/** Receipts on a sheet's lines: attach to a sales line, list, hide, and the QR link for phone capture. */
export const lineProofsRouter = Router();

/**
 * Attaches receipts from the PC (a photo or PDF, for example a GCash screenshot) to one expense or sales line.
 * A sales line only while the sheet is the encoder's to edit; an expense only while it is still Pending.
 * Receipts are never deleted.
 */
lineProofsRouter.post("/:id/:kind/:lineId/proofs", requireRole("ENCODER"), proofUpload, wrap(async (req, res) => {
  const files: Express.Multer.File[] = Array.isArray(req.files) ? req.files : [];
  const r = await loadVisible(req, res);
  if (!r) return;
  const kind = String(req.params.kind);
  if (kind !== "expenses" && kind !== "incomes") return fail(res, 404, "Line not found on this sheet.");
  const lineId = Number(req.params.lineId);
  if (!Number.isInteger(lineId) || lineId < 1) return fail(res, 400, "Bad line id.");
  const line = lineOf(r, kind, lineId);
  if (!line) return fail(res, 404, "Line not found on this sheet. Save the sheet first.");
  if (kind === "expenses" && (line as { status: string }).status !== "PENDING") return fail(res, 409, "This expense is already marked Done, so its receipts are locked.");
  if (kind === "incomes" && denied(res, canEdit(r.status))) return;
  if (files.length < 1) return fail(res, 400, "Choose a photo or PDF to attach.");
  if (line.proofs.length + files.length > LINE_MAX_RECEIPTS) return fail(res, 400, `A line can have at most ${LINE_MAX_RECEIPTS} receipts.`);
  const kinds: ProofKind[] = [];
  for (const f of files) {
    const k = await sniffUpload(f);
    if (!k) return fail(res, 400, `"${displayName(f.originalname)}" is not a photo or PDF. Attach a JPG, PNG, WebP or PDF.`);
    kinds.push(k);
  }
  const written: string[] = [];
  try {
    const stored: { storedName: string; sha256: string; file: Express.Multer.File; kind: ProofKind; size: number }[] = [];
    for (const [i, file] of files.entries()) {
      const prep = await optimizeProof(await readUpload(file), kinds[i]);
      if (!prep) throw new BadImage(displayName(file.originalname));
      const w = await writeProof(prep.buf, prep.kind);
      written.push(w.storedName);
      stored.push({ ...w, file, kind: prep.kind, size: prep.buf.length });
    }
    const updated = await prisma.$transaction(async (tx) => {
      // Re-checked under the lock: the line may have been marked Done or removed, or the sheet submitted, while the files were uploading.
      await lockSheet(tx, r.id);
      if (!(await takesReceipts(tx, kind, line.id))) throw new LineError("This line was just closed or removed, so receipts can no longer be added. Reload.");
      const have = await tx.proofFile.count({ where: { ...owner(kind, line.id), removedAt: null } });
      if (have + stored.length > LINE_MAX_RECEIPTS) throw new LineError(`A line can have at most ${LINE_MAX_RECEIPTS} receipts.`, 400);
      for (const p of stored) {
        await tx.proofFile.create({
          data: {
            ...owner(kind, line.id), originalName: displayName(p.file.originalname), storedName: p.storedName,
            mime: p.kind.mime, size: p.size, sha256: p.sha256, uploadedById: req.user!.id,
          },
        });
      }
      await audit(tx, req.user!.id, "RECEIPT", r.id, { lineNo: line.lineNo, name: line.name, kind: kind === "expenses" ? "expense" : "sale", added: stored.length, receipts: have + stored.length, source: "pc" });
      const proofs = await tx.proofFile.findMany({ where: { ...owner(kind, line.id), removedAt: null }, orderBy: { id: "asc" } });
      return { proofs, income: kind === "incomes" ? await tx.incomeLine.findUniqueOrThrow({ where: { id: line.id }, include: { proofs: livePhotos, slip: true } }) : null };
    });
    res.json({ proofs: updated.proofs.map((p) => ({ id: p.id, name: p.originalName, mime: p.mime, size: p.size, at: p.createdAt.toISOString() })), ...(updated.income ? { line: incomeDto(updated.income, r.reportDate) } : {}) });
  } catch (e) {
    await removeFiles(written);
    if (e instanceof BadImage) return fail(res, 400, e.message);
    if (e instanceof LineError) return fail(res, e.status, e.message);
    throw e;
  }
}));

/** Finds one expense or sales line on a sheet the signed-in person may see. */
function lineOf(r: NonNullable<Awaited<ReturnType<typeof loadVisible>>>, kind: string, lineId: number) {
  if (kind === "expenses") return r.expenses.find((l) => l.id === lineId);
  if (kind === "incomes") return r.incomes.find((l) => l.id === lineId);
  return undefined;
}

/** The receipts a line has right now. The PC checks this every few seconds while the QR code is showing. */
lineProofsRouter.get("/:id/:kind/:lineId/proofs", wrap(async (req, res) => {
  const r = await loadVisible(req, res);
  if (!r) return;
  const lineId = Number(req.params.lineId);
  const line = Number.isInteger(lineId) ? lineOf(r, String(req.params.kind), lineId) : undefined;
  if (!line) return fail(res, 404, "Line not found on this sheet.");
  res.json({ proofs: line.proofs.map((p) => ({ id: p.id, name: p.originalName, mime: p.mime, size: p.size, at: p.createdAt.toISOString() })) });
}));

/**
 * Takes a receipt off a line (the X on its picture). It is only hidden: the file and its row stay, and who removed it and
 * when is recorded, so no receipt is ever really deleted. Allowed only while receipts can still be added.
 */
lineProofsRouter.delete("/:id/:kind/:lineId/proofs/:proofId", requireRole("ENCODER"), wrap(async (req, res) => {
  const r = await loadVisible(req, res);
  if (!r) return;
  const kind = String(req.params.kind);
  const lineId = Number(req.params.lineId);
  const proofId = Number(req.params.proofId);
  const line = Number.isInteger(lineId) ? lineOf(r, kind, lineId) : undefined;
  if (!line || !Number.isInteger(proofId)) return fail(res, 404, "Line not found on this sheet.");
  if (kind === "expenses" && (line as { status: string }).status !== "PENDING") return fail(res, 409, "This expense is already marked Done, so its receipts are locked.");
  if (kind === "incomes" && denied(res, canEdit(r.status))) return;
  const proof = line.proofs.find((p) => p.id === proofId);
  if (!proof) return fail(res, 404, "Receipt not found on this line.");
  let left = line.proofs;
  try {
    left = await prisma.$transaction(async (tx) => {
      // Under the lock: marking the expense Done counts its receipts, so one cannot be taken off at the same moment.
      await lockSheet(tx, r.id);
      if (!(await takesReceipts(tx, kind, line.id))) throw new LineError("This line was just closed or removed, so its receipts are locked. Reload.");
      const n = await tx.proofFile.updateMany({ where: { id: proof.id, removedAt: null }, data: { removedAt: new Date(), removedById: req.user!.id } });
      const live = await tx.proofFile.findMany({ where: { ...owner(kind, line.id), removedAt: null }, orderBy: { id: "asc" } });
      if (n.count === 1) await audit(tx, req.user!.id, "RECEIPT", r.id, { lineNo: line.lineNo, name: line.name, kind: kind === "expenses" ? "expense" : "sale", removed: 1, file: proof.originalName, receipts: live.length });
      return live;
    });
  } catch (e) {
    if (e instanceof LineError) return fail(res, e.status, e.message);
    throw e;
  }
  res.json({ proofs: left.map((p) => ({ id: p.id, name: p.originalName, mime: p.mime, size: p.size, at: p.createdAt.toISOString() })) });
}));

/** Makes the 15-minute link behind the QR code. The token itself is returned once and never stored, only its hash. */
lineProofsRouter.post("/:id/:kind/:lineId/capture", requireRole("ENCODER"), wrap(async (req, res) => {
  const r = await loadVisible(req, res);
  if (!r) return;
  const kind = String(req.params.kind);
  const lineId = Number(req.params.lineId);
  const line = Number.isInteger(lineId) ? lineOf(r, kind, lineId) : undefined;
  if (!line) return fail(res, 404, "Line not found on this sheet. Save the sheet first.");
  if (kind === "expenses" && (line as { status: string }).status !== "PENDING") return fail(res, 409, "This expense is already marked Done.");
  if (kind === "incomes" && denied(res, canEdit(r.status))) return;
  if (line.proofs.length >= LINE_MAX_RECEIPTS) return fail(res, 400, `A line can have at most ${LINE_MAX_RECEIPTS} receipts.`);
  // Links that ran out are only dead keys; clearing them here keeps the table small.
  await prisma.captureToken.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + CAPTURE_MINUTES * 60 * 1000);
  await prisma.captureToken.create({
    data: { tokenHash: hashToken(token), createdById: req.user!.id, expiresAt, ...owner(kind, line.id) },
  });
  res.status(201).json({ token, expiresAt: expiresAt.toISOString() });
}));
