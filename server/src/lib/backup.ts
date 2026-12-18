import { Prisma } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import { access, copyFile, mkdir, readFile, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { config } from "../config.js";
import { prisma } from "../db.js";
import { buildSql, type ColumnType, type TableShape } from "./sqlDump.js";
import { STORED_NAME } from "./proofFile.js";
import { ACCOUNT_TABLES, BACKUP_ENTRY, SQL_ENTRY, type BackupScope, type DecodedSnapshot, BackupError, MAX_JSON, UPLOADS_DIR, decodeSnapshot, encodeSnapshot, insertOrder, reviveRow, type ModelInfo, type Snapshot, type Tables } from "./snapshot.js";
import { ZipFileReader, ZipFileWriter } from "./zip.js";

export type BackupKind = "manual" | "auto" | "pre-deploy" | "pre-restore";
export interface BackupFile { name: string; kind: BackupKind; scope: BackupScope; /** False for a database-only backup (and a pre-restore safety copy). */ withReceipts: boolean; size: number; createdAt: string }

const NAME = /^(\d{8}-\d{6})-(manual|auto|pre-deploy|pre-restore)(-database)?(-no-accounts)?\.zip$/;
/** How many files of each kind are kept; older ones are removed so the folder cannot grow without end. A manual backup carries the receipts, so fewer are kept. */
const KEEP: Record<BackupKind, number> = { manual: 14, auto: 14, "pre-deploy": 8, "pre-restore": 10 };
const OFFSITE_KEEP = 30;
const RECEIPT_MAX = 6 * 1024 * 1024;

// Every model in the Prisma schema, parents first. Reading it from the schema means a new table is backed up automatically.
const MODELS: ModelInfo[] = Prisma.dmmf.datamodel.models.map((m) => ({
  name: m.name,
  dependsOn: m.fields.filter((f) => f.kind === "object" && (f.relationFromFields?.length ?? 0) > 0).map((f) => f.type),
  dateFields: m.fields.filter((f) => f.type === "DateTime").map((f) => f.name),
  fields: m.fields.filter((f) => f.kind === "scalar" || f.kind === "enum").map((f) => f.name),
}));
const ORDER = insertOrder(MODELS);
// Rows are read in primary-key order (Setting's key is not called id).
const KEY_FIELD = Object.fromEntries(Prisma.dmmf.datamodel.models.map((m) => [m.name, m.fields.find((f) => f.isId)!.name]));
const COLUMN_TYPE: Record<string, ColumnType> = { Int: "number", BigInt: "number", Float: "number", Boolean: "boolean", DateTime: "date", Decimal: "decimal" };
const SHAPES: TableShape[] = ORDER.map((name) => ({
  name,
  columns: Prisma.dmmf.datamodel.models.find((m) => m.name === name)!.fields.filter((f) => f.kind === "scalar" || f.kind === "enum").map((f) => ({ name: f.name, type: COLUMN_TYPE[f.type] ?? "string" })),
}));
const delegate = (tx: Prisma.TransactionClient, model: string) =>
  (tx as unknown as Record<string, { findMany: (a: unknown) => Promise<Tables[string]>; createMany: (a: unknown) => Promise<unknown>; deleteMany: () => Promise<unknown>; count: () => Promise<number> }>)[model[0]!.toLowerCase() + model.slice(1)]!;

export const backupName = (kind: BackupKind, scope: BackupScope, withReceipts = true, now = new Date()) =>
  `${now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15)}-${kind}${withReceipts ? "" : "-database"}${scope === "no-accounts" ? "-no-accounts" : ""}.zip`;

/**
 * The path of a stored backup, found by looking the name up in the folder's own listing. A request's text is only ever
 * compared with real file names, never used to build a path, so it cannot point at another file.
 */
export async function storedBackupPath(name: string): Promise<string | null> {
  const found = (await listBackups()).find((f) => f.name === name);
  return found ? join(config.backupDir, found.name) : null;
}

// Names handed out for uploaded restore files. An upload is opened only if its name is one of these.
const issuedUploads = new Set<string>();

/** A fresh random file name for an uploaded backup (in the system temp folder). */
export function newUploadName(): string {
  const name = `alaeh-restore-${randomBytes(8).toString("hex")}.zip`;
  issuedUploads.add(name);
  return name;
}

export function uploadPath(name: string): string | null {
  const found = [...issuedUploads].find((n) => n === name);
  return found ? join(tmpdir(), found) : null;
}

export async function dropUpload(name: string): Promise<void> {
  const path = uploadPath(name);
  issuedUploads.delete(name);
  if (path) await unlink(path).catch(() => undefined);
}

async function latestMigration(tx: Prisma.TransactionClient): Promise<string> {
  const rows = await tx.$queryRaw<{ migration_name: string }[]>`SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name DESC LIMIT 1`;
  return rows[0]?.migration_name ?? "unknown";
}

/** One consistent read of the whole database (a single snapshot, so the tables agree with each other). */
async function readEverything(scope: BackupScope): Promise<{ tables: Tables; migration: string }> {
  return prisma.$transaction(async (tx) => {
    const tables: Tables = {};
    for (const m of ORDER) tables[m] = scope === "no-accounts" && ACCOUNT_TABLES.includes(m) ? [] : await delegate(tx, m).findMany({ orderBy: { [KEY_FIELD[m]!]: "asc" } });
    return { tables, migration: await latestMigration(tx) };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 120_000, maxWait: 10_000 });
}

async function prune(kind: BackupKind, scope: BackupScope, withReceipts: boolean) {
  // Small database-only files must not push full backups (with receipts) out of the kept few.
  const files = (await listBackups()).filter((f) => f.kind === kind && f.scope === scope && f.withReceipts === withReceipts);
  await Promise.all(files.slice(KEEP[kind]).map((f) => unlink(join(config.backupDir, f.name)).catch(() => undefined)));
}

/** Newest first. */
export async function listBackups(): Promise<BackupFile[]> {
  await mkdir(config.backupDir, { recursive: true });
  const names = (await readdir(config.backupDir)).filter((n) => NAME.test(n));
  const files = await Promise.all(names.map(async (name) => {
    const s = await stat(join(config.backupDir, name));
    const m = NAME.exec(name)!;
    const t = m[1]!;
    return { name, kind: m[2] as BackupKind, scope: (m[4] ? "no-accounts" : "full") as BackupScope, withReceipts: m[2] !== "pre-restore" && !m[3], size: s.size, createdAt: new Date(`${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}T${t.slice(9, 11)}:${t.slice(11, 13)}:${t.slice(13, 15)}Z`).toISOString() };
  }));
  return files.sort((a, b) => b.name.localeCompare(a.name));
}

export interface StorageUsage { database: number; receipts: number; backups: number; total: number }

async function folderBytes(dir: string): Promise<number> {
  const names = await readdir(dir).catch(() => [] as string[]);
  const sizes = await Promise.all(names.map((n) => stat(join(dir, n)).then((s) => (s.isFile() ? s.size : 0), () => 0)));
  return sizes.reduce((a, b) => a + b, 0);
}

/** How much room the data takes on the server: database tables + indexes, receipt files, and stored backups. */
export async function storageUsage(): Promise<StorageUsage> {
  const rows = await prisma.$queryRaw<{ bytes: bigint | number | string | null }[]>`SELECT SUM(data_length + index_length) AS bytes FROM information_schema.tables WHERE table_schema = DATABASE()`;
  const database = Number(rows[0]?.bytes ?? 0);
  const [receipts, backups] = await Promise.all([folderBytes(config.uploadDir), folderBytes(config.backupDir)]);
  return { database, receipts, backups, total: database + receipts + backups };
}

export interface BackupResult extends BackupFile { receipts: number; missingReceipts: number; offsite: "off" | "ok" | "failed" }

/** How the most recent backup went, kept in memory for the admin to see (a restart clears it). */
export interface BackupRun { at: string; kind: BackupKind; ok: boolean; error: string | null; offsite: BackupResult["offsite"] }
let lastRun: BackupRun | null = null;

/** The file just written is opened again the way a restore would: the zip must read, database.json must match its checksum and tables, and every receipt must be in it. */
async function verifyBackup(path: string, migration: string, receipts: number): Promise<void> {
  let zip: ZipFileReader | null = null;
  try {
    zip = await ZipFileReader.open(path);
    decodeSnapshot(await zip.read(BACKUP_ENTRY, MAX_JSON), ORDER, migration);
    const inside = zip.names().filter((n) => n.startsWith(UPLOADS_DIR)).length;
    if (inside !== receipts) throw new Error(`holds ${inside} receipt file(s), expected ${receipts}`);
  } catch (e) {
    throw new BackupError(`The backup was written but could not be read back, so it was discarded: ${e instanceof Error ? e.message : "unknown error"}`);
  } finally {
    await zip?.close();
  }
}

/** A second copy in OFFSITE_BACKUP_DIR (another disk or a synced folder), written under a temporary name first. Keeps the newest few, like the main folder. */
async function copyOffsite(from: string, name: string): Promise<BackupResult["offsite"]> {
  const dir = config.offsiteBackupDir;
  if (!dir) return "off";
  try {
    await mkdir(dir, { recursive: true });
    await copyFile(from, join(dir, `${name}.part`));
    await rename(join(dir, `${name}.part`), join(dir, name));
    const old = (await readdir(dir)).filter((n) => NAME.test(n)).sort().reverse().slice(OFFSITE_KEEP);
    await Promise.all(old.map((n) => unlink(join(dir, n)).catch(() => undefined)));
    return "ok";
  } catch (e) {
    console.error("Off-site backup copy failed:", e instanceof Error ? e.message : e);
    return "failed";
  }
}

/**
 * Writes a zip of the database (database.json) and, for a manual backup, every receipt file (uploads/). It is built
 * under a temporary name and renamed when complete, so a half-written file never shows up as a backup. A safety copy
 * taken before a restore holds the database only: a restore never removes receipt files, so there is nothing to lose there.
 */
export async function createBackup(kind: BackupKind, scope: BackupScope = "full", withReceipts = true): Promise<BackupResult> {
  try {
    const made = await writeBackup(kind, scope, withReceipts);
    lastRun = { at: made.createdAt, kind, ok: true, error: null, offsite: made.offsite };
    return made;
  } catch (e) {
    lastRun = { at: new Date().toISOString(), kind, ok: false, error: e instanceof Error ? e.message : "unknown error", offsite: "off" };
    throw e;
  }
}

async function writeBackup(kind: BackupKind, scope: BackupScope, withReceipts: boolean): Promise<BackupResult> {
  await mkdir(config.backupDir, { recursive: true });
  const { tables, migration } = await readEverything(scope);
  const name = backupName(kind, scope, withReceipts);
  const carriesReceipts = kind !== "pre-restore" && withReceipts;
  const final = join(config.backupDir, name);
  const part = `${final}.part`;
  const zip = await ZipFileWriter.create(part);
  let receipts = 0;
  let missingReceipts = 0;
  try {
    const json = encodeSnapshot(tables, migration, scope);
    await zip.add(BACKUP_ENTRY, json);
    const head = JSON.parse(json.toString("utf8")) as Snapshot;
    await zip.add(SQL_ENTRY, Buffer.from(buildSql(tables, SHAPES, head), "utf8"));
    if (carriesReceipts) {
      for (const p of tables.ProofFile ?? []) {
        const stored = String(p.storedName);
        const bytes = STORED_NAME.test(stored) ? await readFile(join(config.uploadDir, stored)).catch(() => null) : null;
        if (!bytes) { missingReceipts++; continue; }
        await zip.add(UPLOADS_DIR + stored, bytes, 1);
        receipts++;
      }
    }
  } catch (e) {
    await zip.abort();
    throw e;
  }
  const size = await zip.finish();
  try { await verifyBackup(part, migration, receipts); } catch (e) { await unlink(part).catch(() => undefined); throw e; }
  await rename(part, final);
  await prune(kind, scope, carriesReceipts);
  const offsite = kind === "pre-restore" ? "off" : await copyOffsite(final, name);
  return { name, kind, scope, withReceipts: carriesReceipts, size, createdAt: new Date().toISOString(), receipts, missingReceipts, offsite };
}

let restoring = false;
export const isRestoring = () => restoring;

export interface RestoreResult {
  counts: Record<string, number>;
  safetyBackup: string;
  /** Name of the database version the backup came from, when it is older than this system's (columns added since hold defaults). */
  fromOlderVersion: string | null;
  /** Receipt files put back on this server because they were missing. */
  restoredReceipts: number;
  /** Receipt records that still have no file (the backup did not hold it either). */
  missingReceipts: number;
}

const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/**
 * Replaces the database with the contents of a backup zip. Order of events: the zip and every receipt in it are fully
 * checked; missing receipt files are put back (files are only ever added, never overwritten or removed); a safety backup
 * of the current data is written; then everything is swapped in ONE transaction (any failure leaves the current data
 * exactly as it was). The restore is recorded in the audit log when the acting admin exists in the backup.
 */
export async function restoreFromFile(path: string, actingUserId: number, source: string): Promise<RestoreResult> {
  if (restoring) throw new BackupError("A restore is already running.");
  restoring = true;
  let zip: ZipFileReader | null = null;
  try {
    try { zip = await ZipFileReader.open(path); } catch { throw new BackupError("That is not a backup .zip made by this system (it could not be opened)."); }
    const migration = await prisma.$transaction((tx) => latestMigration(tx));
    let json: Buffer;
    try { json = await zip.read(BACKUP_ENTRY, MAX_JSON); } catch { throw new BackupError(`That zip has no readable ${BACKUP_ENTRY}: it is not a backup made by this system.`); }
    const snap: DecodedSnapshot = decodeSnapshot(json, ORDER, migration);
    const proofs = (snap.tables.ProofFile ?? []).map((p) => ({ stored: String(p.storedName), sha: String(p.sha256) }));

    // Pass 1: every receipt in the zip must be intact and match the record's own checksum, before anything is touched.
    const inZip = proofs.filter((p) => STORED_NAME.test(p.stored) && zip!.has(UPLOADS_DIR + p.stored));
    for (const p of inZip) {
      let bytes: Buffer;
      try { bytes = await zip.read(UPLOADS_DIR + p.stored, RECEIPT_MAX); } catch { throw new BackupError(`The receipt ${p.stored} inside the backup is damaged.`); }
      if (sha256(bytes) !== p.sha) throw new BackupError(`The receipt ${p.stored} inside the backup does not match its record.`);
    }

    const safety = await createBackup("pre-restore");

    // Pass 2: put back receipt files this server lacks. "wx" never overwrites, and nothing is ever deleted.
    await mkdir(config.uploadDir, { recursive: true });
    let restoredReceipts = 0;
    for (const p of inZip) {
      // "wx" fails if the file exists, so there is no separate check that could race with another writer.
      const wrote = await writeFile(join(config.uploadDir, p.stored), await zip.read(UPLOADS_DIR + p.stored, RECEIPT_MAX), { flag: "wx", mode: 0o640 })
        .then(() => true, (e: NodeJS.ErrnoException) => { if (e.code === "EEXIST") return false; throw e; });
      if (wrote) restoredReceipts++;
    }

    // A backup without accounts leaves every account exactly as it is; the rows it restores must refer to accounts that still exist.
    // Accounts, passwords and settings (the withdraw passcode) are never touched by a restore, whatever the backup holds.
    const order = ORDER.filter((m) => !ACCOUNT_TABLES.includes(m));
    try {
      await prisma.$transaction(async (tx) => {
        for (const m of [...order].reverse()) await delegate(tx, m).deleteMany();
        for (const m of MODELS.filter((x) => order.includes(x.name)).sort((a, b) => ORDER.indexOf(a.name) - ORDER.indexOf(b.name))) {
          const rows = (snap.tables[m.name] ?? []).map((r) => reviveRow(r, m.dateFields, m.fields));
          for (let i = 0; i < rows.length; i += 500) await delegate(tx, m.name).createMany({ data: rows.slice(i, i + 500) });
          if ((await delegate(tx, m.name).count()) !== rows.length) throw new Error(`Restore check failed for ${m.name}`);
        }
        // The log is append-only: this adds one row after the restored history. It needs the acting admin to exist in the restored data.
        const actorExists = (await tx.user.count({ where: { id: actingUserId } })) > 0;
        if (actorExists) {
          await tx.auditLog.create({
            data: { userId: actingUserId, action: "RESTORE", entity: "System", entityId: 0, detail: JSON.stringify({ source, backupCreatedAt: snap.createdAt, safetyBackup: safety.name, counts: snap.counts, restoredReceipts }) },
          });
        }
      }, { timeout: 300_000, maxWait: 10_000 });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003") {
        throw new BackupError("This backup refers to accounts that no longer exist on this system, so it cannot be restored here. Nothing was changed.");
      }
      throw e;
    }

    const present = await Promise.all(proofs.map((p) => access(join(config.uploadDir, p.stored)).then(() => true, () => false)));
    return { counts: snap.counts, safetyBackup: safety.name, fromOlderVersion: snap.olderVersion ? snap.migration : null, restoredReceipts, missingReceipts: present.filter((ok) => !ok).length };
  } finally {
    await zip?.close();
    restoring = false;
  }
}

export interface BackupStatus {
  autoOn: boolean;
  /** When the newest automatic backup was made. */
  newestAuto: string | null;
  /** Automatic backups are on but the newest is older than one and a half cycles (or there is none). */
  overdue: boolean;
  offsiteOn: boolean;
  last: BackupRun | null;
}

export function backupStatus(files: BackupFile[], now = Date.now()): BackupStatus {
  const newest = files.find((f) => f.kind === "auto")?.createdAt ?? null;
  const limit = config.autoBackupHours * 1.5 * 3_600_000;
  return {
    autoOn: config.autoBackup, newestAuto: newest,
    overdue: config.autoBackup && (!newest || now - Date.parse(newest) > limit),
    offsiteOn: config.offsiteBackupDir !== null, last: lastRun,
  };
}
