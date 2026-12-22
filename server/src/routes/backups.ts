import bcrypt from "bcryptjs";
import { Router, type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import multer from "multer";
import { tmpdir } from "node:os";
import { z } from "zod";
import { prisma } from "../db.js";
import { backupStatus, createBackup, dropUpload, isRestoring, listBackups, newUploadName, restoreFromFile, storageUsage, storedBackupPath, uploadPath } from "../lib/backup.js";
import { securityLog } from "../lib/securityLog.js";
import { BACKUP_MAX_BYTES, BackupError } from "../lib/snapshot.js";
import type { BackupFile } from "../lib/backup.js";
import { requireAuth, requireRole, wrap } from "../middleware/auth.js";
import { requirePasswordChanged } from "../middleware/passwordGate.js";

/**
 * Database backup, download and restore.
 * - Admin: full backups (with accounts), can restore any backup (also asks for the admin's password).
 * - Encoder: backups WITHOUT accounts (no password hashes), download of those only, no restore. Restore would let anyone
 *   rewrite approved sheets, so it stays with the admin.
 */
export const backupsRouter = Router();
backupsRouter.use(requireAuth, requirePasswordChanged);

const isAdmin = (req: Request) => req.user!.role === "ADMIN";

const audit = (userId: number, action: string, detail: unknown) =>
  prisma.auditLog.create({ data: { userId, action, entity: "System", entityId: 0, detail: JSON.stringify(detail) } });

backupsRouter.get("/", wrap(async (req, res) => {
  const [all, usage] = await Promise.all([listBackups(), storageUsage()]);
  res.json({ backups: isAdmin(req) ? all : all.filter((b) => b.scope === "no-accounts"), restoring: isRestoring(), usage, status: isAdmin(req) ? backupStatus(all) : null });
}));

const createBody = z.object({ receipts: z.boolean().default(true) });

backupsRouter.post("/", wrap(async (req, res) => {
  if (isRestoring()) return void res.status(409).json({ error: "A restore is running. Try again in a moment." });
  const body = createBody.safeParse(req.body ?? {});
  if (!body.success) return void res.status(400).json({ error: "Choose everything or database only." });
  const backup = await createBackup("manual", isAdmin(req) ? "full" : "no-accounts", body.data.receipts);
  await audit(req.user!.id, "BACKUP", { name: backup.name, withReceipts: backup.withReceipts, size: backup.size, receipts: backup.receipts, missingReceipts: backup.missingReceipts });
  res.status(201).json({ backup });
}));

backupsRouter.get("/:name/download", wrap(async (req, res) => {
  const name = String(req.params.name);
  // An encoder may only take backups that hold no accounts.
  const visible = (await listBackups()).some((b: BackupFile) => b.name === name && (isAdmin(req) || b.scope === "no-accounts"));
  const path = visible ? await storedBackupPath(name) : null;
  if (!path) return void res.status(404).json({ error: "Backup not found." });
  // Recorded before anything is sent: a backup holds the whole system.
  await securityLog(prisma, req.user!.id, "BACKUP_DOWNLOAD", "System", 0, { name });
  res.download(path, name, (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: "Backup not found." });
  });
}));

// The uploaded zip goes to a temporary file (receipts can make it large), removed once the restore is over.
const upload = multer({ storage: multer.diskStorage({ destination: tmpdir(), filename: (_req, _file, cb) => cb(null, newUploadName()) }), limits: { fileSize: BACKUP_MAX_BYTES, files: 1, fields: 6 } }).single("file");
const acceptFile = (req: Request, res: Response, next: NextFunction) =>
  upload(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) return void res.status(err.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: err.code === "LIMIT_FILE_SIZE" ? "That file is too large to be a backup of this system." : "Send one backup file." });
    next(err);
  });

const restoreBody = z.object({
  password: z.string().min(1, "Enter your password."),
  confirm: z.literal("RESTORE", { message: 'Type RESTORE to confirm.' }),
  name: z.string().optional(),
});

// A wrong password here must not be guessable at speed.
const restoreLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false, message: { error: "Too many restore attempts. Wait a few minutes." } });

/** Checks the request and runs the restore; sends the response itself. */
async function restore(req: Request, res: Response) {
  const body = restoreBody.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: body.error.issues[0]?.message ?? "Check the form." });
  const me = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (!me || !(await bcrypt.compare(body.data.password, me.passwordHash))) return void res.status(403).json({ error: "That password is not correct." });

  let path: string | null;
  let source: string;
  if (req.file) {
    path = uploadPath(req.file.filename);
    source = `upload: ${req.file.originalname.slice(0, 80)}`;
  } else if (body.data.name) {
    path = await storedBackupPath(body.data.name);
    source = `server: ${body.data.name}`;
  } else {
    return void res.status(400).json({ error: "Choose a backup to restore." });
  }
  if (!path) return void res.status(404).json({ error: "Backup not found." });

  try {
    res.json({ result: await restoreFromFile(path, req.user!.id, source) });
  } catch (e) {
    if (e instanceof BackupError) return void res.status(422).json({ error: e.message });
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return void res.status(404).json({ error: "Backup not found." });
    throw e;
  }
}

backupsRouter.post("/restore", requireRole("ADMIN"), restoreLimit, acceptFile, wrap(async (req, res) => {
  try {
    await restore(req, res);
  } finally {
    // An uploaded file is removed whatever the outcome (also when the password or form was refused).
    if (req.file) await dropUpload(req.file.filename);
  }
}));
