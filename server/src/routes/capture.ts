import { createHash } from "node:crypto";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { prisma } from "../db.js";
import { audit } from "../lib/audit.js";
import { displayName, type ProofKind } from "../lib/proofFile.js";
import { BadImage, optimizeProof } from "../lib/proofImage.js";
import { removeFiles, writeProof } from "../lib/proofStore.js";
import { readUpload, sniffUpload } from "../lib/uploadTemp.js";
import { LineError } from "../lib/lineDiff.js";
import { owner, takesReceipts } from "../lib/receiptLine.js";
import { lockSheet } from "../lib/sheetLock.js";
import { formatSlip } from "../lib/slipNumber.js";
import { wrap } from "../middleware/auth.js";
import { proofUpload } from "../middleware/upload.js";

/**
 * The phone side of "Capture with phone". No login: the long random token in the link is the only thing that ties the
 * phone to one line, and it expires. Only a hash of it is stored. Photos only, a few per link, never more than the line allows.
 */
export const captureRouter = Router();

export const CAPTURE_MINUTES = 15;
export const CAPTURE_MAX_PHOTOS = 10;
/** A line can hold this many receipts in all (the same limit as uploading from the PC). */
export const LINE_MAX_RECEIPTS = 10;

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

captureRouter.use(rateLimit({ windowMs: 5 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false, message: { error: "Too many attempts. Try again in a few minutes." } }));

const INVALID = "This link is not valid or has expired. Make a new QR code on the computer.";

const FULL = "That is the most photos this receipt can take.";

async function findLink(token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const t = await prisma.captureToken.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      expenseLine: { include: { report: { select: { id: true, status: true } }, _count: { select: { proofs: { where: { removedAt: null } } } } } },
      incomeLine: { include: { report: { select: { id: true, status: true } }, _count: { select: { proofs: { where: { removedAt: null } } } } } },
    },
  });
  if (!t || t.expiresAt.getTime() <= Date.now()) return null;
  return t;
}

/** Can this line still take a receipt? A Done expense is locked; a sales line is open only while the sheet is the encoder's. */
function lineState(t: NonNullable<Awaited<ReturnType<typeof findLink>>>) {
  if (t.expenseLine) return { ok: t.expenseLine.status === "PENDING", why: "This expense is already marked Done.", have: t.expenseLine._count.proofs, name: t.expenseLine.name, amount: t.expenseLine.amount.toFixed(2), kind: "expense" as const, slip: t.expenseLine.slipId ? formatSlip(t.expenseLine.slipId) : (t.expenseLine.receiptNo ?? "") };
  const l = t.incomeLine!;
  return { ok: l.report.status === "DRAFT" || l.report.status === "RETURNED", why: "This sheet was already submitted, so receipts can no longer be added.", have: l._count.proofs, name: l.name, amount: l.amount.toFixed(2), kind: "sale" as const, slip: "" };
}

/** What the phone shows before it takes a photo, so the person can see it is the right line. */
captureRouter.get("/:token", wrap(async (req, res) => {
  const t = await findLink(String(req.params.token));
  if (!t) return void res.status(404).json({ error: INVALID });
  const s = lineState(t);
  res.json({
    kind: s.kind, name: s.name, amount: s.amount, slip: s.slip, expiresAt: t.expiresAt.toISOString(),
    sent: t.photos, remaining: s.ok ? Math.max(0, Math.min(CAPTURE_MAX_PHOTOS - t.photos, LINE_MAX_RECEIPTS - s.have)) : 0,
    closed: s.ok ? null : s.why,
  });
}));

/** Before the photos are read: a made-up link must not make the server take in up to 50 MB. */
const knownLink = wrap(async (req, res, next) => {
  if (!(await findLink(String(req.params.token)))) return void res.status(404).json({ error: INVALID });
  next();
});

captureRouter.post("/:token", knownLink, proofUpload, wrap(async (req, res) => {
  const files: Express.Multer.File[] = Array.isArray(req.files) ? req.files : [];
  const t = await findLink(String(req.params.token));
  if (!t) return void res.status(404).json({ error: INVALID });
  const s = lineState(t);
  if (!s.ok) return void res.status(409).json({ error: s.why });
  if (files.length < 1) return void res.status(400).json({ error: "No photo was received." });
  if (t.photos + files.length > CAPTURE_MAX_PHOTOS || s.have + files.length > LINE_MAX_RECEIPTS) return void res.status(400).json({ error: FULL });
  const kinds: ProofKind[] = [];
  for (const f of files) {
    const k = await sniffUpload(f);
    if (!k || !k.mime.startsWith("image/")) return void res.status(400).json({ error: `"${displayName(f.originalname)}" is not a photo.` });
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
    const sent = await prisma.$transaction(async (tx) => {
      // Re-checked under the lock: the line may have been marked Done or removed, the sheet submitted, or other photos added meanwhile.
      const line = t.expenseLine ?? t.incomeLine!;
      const kind = t.expenseLine ? "expenses" : "incomes";
      const reportId = line.report.id;
      await lockSheet(tx, reportId);
      if (!(await takesReceipts(tx, kind, line.id))) throw new LineError(s.why);
      const link = await tx.captureToken.findUnique({ where: { id: t.id }, select: { photos: true } });
      if (!link) throw new LineError(INVALID);
      const have = await tx.proofFile.count({ where: { ...owner(kind, line.id), removedAt: null } });
      if (link.photos + stored.length > CAPTURE_MAX_PHOTOS || have + stored.length > LINE_MAX_RECEIPTS) throw new LineError(FULL, 400);
      for (const p of stored) {
        await tx.proofFile.create({
          data: {
            ...owner(kind, line.id),
            originalName: `phone-${Date.now()}.${p.kind.ext}`, storedName: p.storedName, mime: p.kind.mime, size: p.size, sha256: p.sha256, uploadedById: t.createdById,
          },
        });
      }
      const upd = await tx.captureToken.update({ where: { id: t.id }, data: { photos: { increment: stored.length } } });
      await audit(tx, t.createdById, "RECEIPT", reportId, { lineNo: line.lineNo, name: line.name, kind: s.kind, added: stored.length, receipts: have + stored.length, source: "phone" });
      return { photos: upd.photos, have: have + stored.length };
    });
    res.json({ sent: sent.photos, remaining: Math.max(0, Math.min(CAPTURE_MAX_PHOTOS - sent.photos, LINE_MAX_RECEIPTS - sent.have)) });
  } catch (e) {
    await removeFiles(written);
    if (e instanceof BadImage) return void res.status(400).json({ error: e.message });
    if (e instanceof LineError) return void res.status(e.status).json({ error: e.message });
    throw e;
  }
}));
