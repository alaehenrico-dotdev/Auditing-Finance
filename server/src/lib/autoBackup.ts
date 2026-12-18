import { config } from "../config.js";
import { createBackup, isRestoring, listBackups } from "./backup.js";
import { alertBackupProblem } from "./systemAlerts.js";

/** Makes a full backup by itself when the newest automatic one is older than AUTO_BACKUP_HOURS. Checked shortly after start and every 30 minutes. */
export async function runAutoBackupIfDue(now = Date.now()): Promise<string | null> {
  if (isRestoring()) return null;
  const last = (await listBackups()).find((f) => f.kind === "auto");
  if (last && now - Date.parse(last.createdAt) < config.autoBackupHours * 3_600_000) return null;
  const made = await createBackup("auto");
  console.log(`Automatic backup written: ${made.name} (${made.receipts} receipt file(s))`);
  if (made.offsite === "failed") alertBackupProblem("The off-site backup copy failed", new Error("OFFSITE_BACKUP_DIR could not be written to."));
  return made.name;
}

export function startAutoBackup() {
  if (!config.autoBackup) return;
  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    runAutoBackupIfDue().catch((e) => { console.error("Automatic backup failed:", e); alertBackupProblem("The automatic backup failed", e); }).finally(() => { running = false; });
  };
  setTimeout(tick, 60_000).unref();
  setInterval(tick, 30 * 60_000).unref();
}
