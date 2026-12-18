import "dotenv/config";
import { resolve } from "node:path";
import { parseWeekdays } from "./lib/missingDays.js";

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable: ${name}`);
  return v;
}

/** A guessable signing secret lets anyone mint a login token, so a short one stops the server from starting. */
function strongSecret(name: string): string {
  const v = required(name);
  if (v.length < 32) throw new Error(`${name} must be at least 32 characters. Generate one with: node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`);
  return v;
}

/** Receipt files. Must live outside the release folder in production, or the next deploy would leave them behind. */
function uploadDir(): string {
  const v = process.env.UPLOAD_DIR;
  if (v) return resolve(v);
  if (process.env.NODE_ENV === "production") throw new Error("Missing required environment variable: UPLOAD_DIR (an absolute path outside the release folder, e.g. /var/www/AlaEhFinance/shared/uploads)");
  return resolve(process.cwd(), "uploads");
}

/** Where in-app backups are kept. Defaults to a folder beside the receipts, which already lives outside the release folder in production. */
function backupDir(): string {
  const v = process.env.BACKUP_DIR;
  if (v) return resolve(v);
  return process.env.NODE_ENV === "production" ? resolve(uploadDir(), "..", "app-backups") : resolve(process.cwd(), "backups");
}

function digestHour(): number {
  const h = Number(process.env.DIGEST_HOUR ?? 9);
  return Number.isInteger(h) && h >= 0 && h <= 23 ? h : 9;
}

export const config = {
  uploadDir: uploadDir(),
  backupDir: backupDir(),
  /** A full backup is made by itself when the newest one is older than this many hours. AUTO_BACKUP=false turns it off. */
  autoBackup: process.env.AUTO_BACKUP !== "false",
  autoBackupHours: Math.max(1, Number(process.env.AUTO_BACKUP_HOURS) || 24),
  /** A second folder (another disk, a synced or mounted drive) each new backup is copied to. Unset = no copy. */
  offsiteBackupDir: process.env.OFFSITE_BACKUP_DIR ? resolve(process.env.OFFSITE_BACKUP_DIR) : null,
  /** Days of the week with no sheet expected (0 = Sunday), so they are not reported as missing. Example: CLOSED_WEEKDAYS=0 */
  closedWeekdays: parseWeekdays(process.env.CLOSED_WEEKDAYS),
  /** The morning email lists missing and long-waiting sheets. DAILY_DIGEST=false turns it off; DIGEST_HOUR is the Manila hour (0-23) it goes out from. */
  dailyDigest: process.env.DAILY_DIGEST !== "false",
  digestHour: digestHour(),
  /** Marking an expense Done (remit, sukli, receipts) is on unless ENABLE_SETTLE=false. */
  enableSettle: process.env.ENABLE_SETTLE !== "false",
  port: Number(process.env.PORT ?? 4100),
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5174",
  jwtSecret: strongSecret("JWT_SECRET"),
  /** Set when the API sits behind a reverse proxy (hops, or "loopback") so rate limits see the real client IP. */
  trustProxy: process.env.TRUST_PROXY,
};
