import { randomUUID } from "node:crypto";
import type { Request } from "express";
import type { Prisma } from "@prisma/client";

/** How long a sign-in lasts; the token expires after the same time, so older rows are not live devices. */
export const SESSION_HOURS = 12;
export const sessionCutoff = () => new Date(Date.now() - SESSION_HOURS * 3_600_000);

/** "Chrome on Windows" from a User-Agent. Order matters: Edge and Opera also say Chrome, Android also says Linux. */
export function deviceLabel(ua: string): string {
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox"
    : /Chrome\/|CriOS\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows"
    : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /CrOS/.test(ua) ? "ChromeOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

/** Records a sign-in and returns its id, which goes into the token. */
export async function createSession(db: Pick<Prisma.TransactionClient, "session">, userId: number, req: Request): Promise<string> {
  const id = randomUUID();
  await db.session.create({ data: { id, userId, device: deviceLabel(String(req.headers["user-agent"] ?? "")), ip: (req.ip ?? "").slice(0, 64) || null } });
  return id;
}
