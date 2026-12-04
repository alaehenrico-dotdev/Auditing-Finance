// Fails when a NEW migration can lose or rewrite data, unless the author explicitly accepts it.
// Accept with a line in the migration:  -- destructive-ok: <why this is safe, and that a backup/restore path exists>
// Migrations up to BASELINE were reviewed before this check existed and are skipped.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const BASELINE = "20261203070000_sukli_from_expenses";
const dir = "server/prisma/migrations";
const RISKY = [
  [/\bDROP\s+(TABLE|COLUMN|INDEX|FOREIGN KEY|DATABASE)\b/i, "drops schema objects"],
  [/\bTRUNCATE\b/i, "truncates a table"],
  [/\bDELETE\s+FROM\b/i, "deletes rows"],
  [/\bALTER\s+TABLE\b[^;]*\b(MODIFY|CHANGE|RENAME)\b/i, "changes or renames a column/table (can truncate or break data)"],
  [/\bUPDATE\b[^;]*\bSET\b(?![^;]*\bWHERE\b)/i, "UPDATE without WHERE rewrites every row"],
];

let failed = false;
for (const name of readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
  if (name <= BASELINE) continue;
  const sql = readFileSync(join(dir, name, "migration.sql"), "utf8");
  if (/^\s*--\s*destructive-ok:\s*\S+/im.test(sql)) continue;
  const code = sql.replace(/--.*$/gm, ""); // ignore comments when matching
  for (const [re, why] of RISKY) {
    if (re.test(code)) {
      console.error(`${name}: ${why}. Add "-- destructive-ok: <reason>" if intended, and use expand/contract (see deploy/DATABASE.md).`);
      failed = true;
    }
  }
}
if (failed) process.exit(1);
console.log("Migration safety check passed.");
