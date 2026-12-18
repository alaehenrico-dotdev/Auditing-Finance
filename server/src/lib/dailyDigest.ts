import { config } from "../config.js";
import { prisma } from "../db.js";
import { digestMail } from "./digest.js";
import { manilaToday } from "./missingDays.js";
import { findMissingDays } from "./missingSheets.js";
import { sendAlert } from "./mailer.js";

const KEY = "digest_last_sent";
const LOOKBACK_DAYS = 14;
const WAIT_HOURS = 24;

const manilaHour = (now: Date) => new Date(now.getTime() + 8 * 3_600_000).getUTCHours();
const daysBefore = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/**
 * Emails the admin once a day, from DIGEST_HOUR (Philippine time), when a recent day has no sheet or a submitted sheet has waited
 * more than a day for approval. A quiet day sends nothing. Returns whether an email went out.
 */
export async function runDailyDigestIfDue(now = new Date()): Promise<boolean> {
  const today = manilaToday(now);
  if (manilaHour(now) < config.digestHour) return false;
  if ((await prisma.setting.findUnique({ where: { key: KEY } }))?.value === today) return false;

  const [missing, waiting] = await Promise.all([
    findMissingDays(daysBefore(today, LOOKBACK_DAYS), daysBefore(today, 1)),
    prisma.report.findMany({
      where: { status: "PUBLISHED", publishedAt: { lt: new Date(now.getTime() - WAIT_HOURS * 3_600_000) } },
      orderBy: { reportDate: "asc" },
      select: { id: true, reportDate: true, publishedAt: true, preparedBy: { select: { name: true } } },
    }),
  ]);
  const waits = waiting.map((w) => ({ id: w.id, date: w.reportDate.toISOString().slice(0, 10), preparedBy: w.preparedBy.name, publishedAt: w.publishedAt! }));
  const remember = () => prisma.setting.upsert({ where: { key: KEY }, create: { key: KEY, value: today }, update: { value: today } });
  // A quiet day is remembered too, so the check runs once a day. A failed send is tried again at the next tick.
  if (!digestMail(missing, waits, now, "")) { await remember(); return false; }
  const sent = await sendAlert((url) => digestMail(missing, waits, now, url)!, "daily digest");
  if (sent) await remember();
  return sent;
}

export function startDailyDigest() {
  if (!config.dailyDigest) return;
  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    runDailyDigestIfDue().catch((e) => console.error("Daily digest failed:", e)).finally(() => { running = false; });
  };
  setTimeout(tick, 2 * 60_000).unref();
  setInterval(tick, 30 * 60_000).unref();
}
