import { sendAlert } from "./mailer.js";

const lastSent = new Map<string, number>();

/** True the first time for a key and then not again until `gapMs` has passed, so a fault that repeats does not flood the inbox. */
export function shouldAlert(key: string, gapMs: number, now = Date.now()): boolean {
  const last = lastSent.get(key);
  if (last !== undefined && now - last < gapMs) return false;
  lastSent.set(key, now);
  return true;
}

const HOUR = 3_600_000;
const brief = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).split("\n")[0]!.slice(0, 200);

export function alertBackupProblem(what: string, e: unknown): void {
  if (!shouldAlert(`backup:${what}`, 12 * HOUR)) return;
  void sendAlert((appUrl) => ({
    badge: "Backup problem", tone: "bad", title: what,
    intro: "The last automatic backup did not complete as it should. It is tried again every 30 minutes. Until it works, the newest copy is older than it should be.",
    items: [{ text: brief(e) }, { text: "Settings > Backups shows the files and can make one by hand." }], appUrl,
  }), "backup alert");
}

/** A 500 on the API. Only the method, path (no query) and the first line of the error go out, never a request body. */
export function alertServerError(method: string, path: string, e: unknown): void {
  if (!shouldAlert("server-error", HOUR)) return;
  void sendAlert((appUrl) => ({
    badge: "Server error", tone: "bad", title: "The server hit an unexpected error",
    intro: "One request failed with a 500. Further errors in the next hour are not emailed; they are in the server log.",
    items: [{ text: `${method} ${path}` }, { text: brief(e) }], appUrl,
  }), "server-error alert");
}
