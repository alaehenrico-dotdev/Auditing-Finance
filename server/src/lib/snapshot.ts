import { createHash } from "node:crypto";

/** A backup is one .zip: database.json (a small header plus every table's rows) and uploads/ (the receipt files). This module is the pure part (no database, no disk). */
export const BACKUP_FORMAT = "alaeh-finance-backup";
export const BACKUP_VERSION = 1;
/** The database inside the zip, and the folder the receipt files sit in. */
export const BACKUP_ENTRY = "database.json";
/** A readable SQL copy of the same rows (not used by restore). */
export const SQL_ENTRY = "database.sql";
export const UPLOADS_DIR = "uploads/";
/** Largest backup file the restore accepts, compressed. */
export const BACKUP_MAX_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_JSON = 600 * 1024 * 1024;
export { MAX_JSON };

/** "full" holds everything; "no-accounts" leaves out the User table (so no password hashes) and never touches accounts when restored. */
/** Tables a "no-accounts" backup leaves empty and never touches on restore: accounts and the secrets kept beside them. */
export const ACCOUNT_TABLES = ["User", "Setting", "Session"];

export type BackupScope = "full" | "no-accounts";

export type Row = Record<string, unknown>;
export type Tables = Record<string, Row[]>;

export interface Snapshot {
  format: typeof BACKUP_FORMAT;
  version: number;
  createdAt: string;
  scope: BackupScope;
  /** Name of the newest applied migration: a backup only restores into the same schema. */
  migration: string;
  counts: Record<string, number>;
  /** SHA-256 of the tables as written, so a damaged or edited file is refused. */
  sha256: string;
  tables: Tables;
}

/** A problem the person can act on (bad file, wrong version), as opposed to a server fault. */
export class BackupError extends Error {}

const digest = (tables: Tables) => createHash("sha256").update(JSON.stringify(tables)).digest("hex");

/** The bytes of database.json. */
export function encodeSnapshot(tables: Tables, migration: string, scope: BackupScope = "full", now = new Date()): Buffer {
  const snap: Snapshot = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: now.toISOString(),
    scope,
    migration,
    counts: Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length])),
    sha256: digest(tables),
    tables,
  };
  return Buffer.from(JSON.stringify(snap), "utf8");
}

export interface DecodedSnapshot extends Snapshot {
  /** The backup was made by an older version of the database (columns added since hold their defaults). */
  olderVersion: boolean;
}

/**
 * Checks the text of database.json. Throws BackupError with a plain message when it is not usable.
 * A backup from an OLDER database version is accepted (migrations only ever add), a NEWER one is refused.
 */
export function decodeSnapshot(json: Buffer, expectedTables: string[], expectedMigration: string): DecodedSnapshot {
  let snap: Snapshot;
  try {
    snap = JSON.parse(json.toString("utf8")) as Snapshot;
  } catch {
    throw new BackupError("That is not a backup made by this system (database.json could not be read).");
  }
  if (!snap || snap.format !== BACKUP_FORMAT || typeof snap.tables !== "object" || snap.tables === null) {
    throw new BackupError("That is not a backup file made by this system.");
  }
  if (snap.scope !== "full" && snap.scope !== "no-accounts") throw new BackupError("That backup does not say what it contains.");
  if (snap.version !== BACKUP_VERSION) throw new BackupError(`This backup uses format ${snap.version}; this system reads format ${BACKUP_VERSION}.`);
  if (typeof snap.migration !== "string") throw new BackupError("That backup does not say which database version it is from.");
  if (snap.migration > expectedMigration) {
    throw new BackupError(`This backup is from a newer database version (${snap.migration}) than this system has (${expectedMigration}). Update the system first, then restore it.`);
  }
  const olderVersion = snap.migration < expectedMigration;
  if (!olderVersion) {
    for (const t of expectedTables) {
      if (!Array.isArray(snap.tables[t])) throw new BackupError(`The backup is missing the ${t} table.`);
    }
    if (Object.keys(snap.tables).some((t) => !expectedTables.includes(t))) throw new BackupError("The backup has tables this system does not know.");
  }
  if (snap.scope === "no-accounts" && ACCOUNT_TABLES.some((t) => snap.tables[t]?.length)) throw new BackupError("That backup says it has no accounts but it does.");
  if (digest(snap.tables) !== snap.sha256) throw new BackupError("The backup is damaged or has been edited: its checksum does not match.");
  // An older backup has no table for anything added since (treated as empty) and may hold tables since removed (ignored).
  if (olderVersion) {
    const kept: Tables = {};
    for (const t of expectedTables) kept[t] = Array.isArray(snap.tables[t]) ? snap.tables[t]! : [];
    snap.tables = kept;
    snap.counts = Object.fromEntries(expectedTables.map((t) => [t, kept[t]!.length]));
  }
  return { ...snap, olderVersion };
}

export interface ModelInfo { name: string; dependsOn: string[]; dateFields: string[]; /** Columns this system's table has; anything else in an older backup is dropped. */ fields?: string[] }

/** Parents before children, so rows can be inserted in this order and deleted in the reverse. */
export function insertOrder(models: ModelInfo[]): string[] {
  const done: string[] = [];
  const pending = new Map(models.map((m) => [m.name, m.dependsOn.filter((d) => d !== m.name)]));
  while (pending.size) {
    const ready = [...pending].filter(([, deps]) => deps.every((d) => done.includes(d))).map(([n]) => n).sort();
    if (!ready.length) throw new Error("Circular table dependency");
    for (const n of ready) { done.push(n); pending.delete(n); }
  }
  return done;
}

/** JSON turns dates into text; put them back as Date. Money stays a decimal string, which Prisma accepts. */
export function reviveRow(row: Row, dateFields: string[], fields?: string[]): Row {
  const out: Row = fields ? Object.fromEntries(Object.entries(row).filter(([k]) => fields.includes(k))) : { ...row };
  for (const f of dateFields) {
    const v = out[f];
    if (typeof v === "string") {
      const d = new Date(v);
      if (Number.isNaN(d.getTime())) throw new BackupError(`The backup has a bad date in ${f}.`);
      out[f] = d;
    }
  }
  return out;
}
