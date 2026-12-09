import type { Row, Tables } from "./snapshot.js";

/**
 * A readable SQL copy of a backup: plain INSERT statements, parents first, in one transaction. It goes in the zip next
 * to database.json so a person (or the mysql client) can inspect or load the data without this app. The app itself
 * restores from database.json, which is checked and typed; this file is the human-friendly copy of the same rows.
 */
export type ColumnType = "string" | "number" | "boolean" | "date" | "decimal";
export interface TableShape { name: string; columns: { name: string; type: ColumnType }[] }

const ESCAPES: Record<string, string> = { "\0": "\\0", "\n": "\\n", "\r": "\\r", "\\": "\\\\", "'": "\\'", "\x1a": "\\Z" };
export const quote = (s: string) => `'${s.replace(/[\0\n\r\\'\x1a]/g, (c) => ESCAPES[c]!)}'`;

const DECIMAL = /^-?\d+(\.\d+)?$/;

export function sqlValue(v: unknown, type: ColumnType): string {
  if (v === null || v === undefined) return "NULL";
  if (type === "boolean") return v ? "1" : "0";
  if (type === "number") return String(Number(v));
  if (type === "decimal") {
    const s = String(v);
    if (!DECIMAL.test(s)) throw new Error(`Not a decimal: ${s}`);
    return s;
  }
  if (type === "date") {
    const d = new Date(String(v));
    if (Number.isNaN(d.getTime())) throw new Error(`Not a date: ${String(v)}`);
    return `'${d.toISOString().replace("T", " ").replace("Z", "")}'`; // UTC, as Prisma stores it
  }
  return quote(String(v));
}

export function buildSql(tables: Tables, order: TableShape[], meta: { createdAt: string; migration: string; scope?: string; counts: Record<string, number> }): string {
  const out: string[] = [
    "-- Ala Eh Auditing and Finance System: data backup",
    `-- Created ${meta.createdAt} (UTC). Database version: ${meta.migration}`,
    "-- Data only. Load into an empty database that already has this version's tables (prisma migrate deploy),",
    "-- for example:  mysql -u USER -p DATABASE < database.sql",
    "-- Receipt files are in the uploads/ folder of the zip.",
    ...(meta.scope === "no-accounts" ? ["-- Accounts (the User table) are deliberately not included."] : []),
    "SET NAMES utf8mb4;",
    "SET time_zone = '+00:00';",
    "START TRANSACTION;",
  ];
  for (const t of order) {
    const rows: Row[] = tables[t.name] ?? [];
    out.push("", `-- ${t.name}: ${rows.length} row(s)`);
    const cols = t.columns.map((c) => `\`${c.name}\``).join(", ");
    for (let i = 0; i < rows.length; i += 200) {
      const values = rows.slice(i, i + 200).map((r) => `(${t.columns.map((c) => sqlValue(r[c.name], c.type)).join(", ")})`);
      out.push(`INSERT INTO \`${t.name}\` (${cols}) VALUES\n${values.join(",\n")};`);
    }
  }
  out.push("", "COMMIT;", "");
  return out.join("\n");
}
