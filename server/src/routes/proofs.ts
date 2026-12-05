import { Router } from "express";
import { prisma } from "../db.js";
import { proofPath } from "../lib/proofStore.js";
import { requireAuth, wrap } from "../middleware/auth.js";
import { requirePasswordChanged } from "../middleware/passwordGate.js";

export const proofsRouter = Router();
proofsRouter.use(requireAuth, requirePasswordChanged);

/** Sends one receipt. Behind login and the same who-sees-which-sheet rule as the sheet itself. */
proofsRouter.get("/:id", wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return void res.status(400).json({ error: "Bad file id." });
  const p = await prisma.proofFile.findUnique({
    where: { id },
    include: {
      expenseLine: { select: { report: { select: { status: true, preparedById: true } } } },
      incomeLine: { select: { report: { select: { status: true, preparedById: true } } } },
    },
  });
  const u = req.user!;
  const r = (p?.expenseLine ?? p?.incomeLine)?.report;
  const visible = p && r && (u.role === "ADMIN" ? r.status !== "DRAFT" : r.preparedById === u.id);
  if (!p || p.removedAt || !visible) return void res.status(404).json({ error: "File not found." });
  res.type(p.mime);
  res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(p.originalName)}`);
  res.setHeader("Cache-Control", "private, max-age=3600");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.sendFile(proofPath(p.storedName), { dotfiles: "deny" }, (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: "The file is missing on the server." });
  });
}));
