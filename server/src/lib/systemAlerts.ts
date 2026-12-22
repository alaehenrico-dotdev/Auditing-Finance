import { shouldAlert } from "./alertThrottle.js";
import { sendAlert } from "./mailer.js";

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

/** The phone link in an address is a working key, so it is cut out before the address is emailed. */
export const safePath = (path: string) => path.replace(/(\/capture\/)[^/]+/, "$1…");

/** A 500 on the API. Only the method, path (no query) and the first line of the error go out, never a request body. */
export function alertServerError(method: string, path: string, e: unknown, ref = ""): void {
  if (!shouldAlert("server-error", HOUR)) return;
  void sendAlert((appUrl) => ({
    badge: "Server error", tone: "bad", title: "The server hit an unexpected error",
    intro: "One request failed. Further errors in the next hour are not emailed; they are in the server log.",
    items: [{ text: `${method} ${safePath(path)}` }, { text: brief(e) }, ...(ref ? [{ text: `Reference in the server log: ${ref}` }] : [])], appUrl,
  }), "server-error alert");
}
