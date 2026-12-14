import nodemailer from "nodemailer";
import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";

const KEY = "notify_email";

/** SMTP comes from the environment (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM). Without SMTP_HOST nothing is sent. */
export const smtpConfigured = () => !!process.env.SMTP_HOST;

export async function getNotifyEmail(): Promise<string> {
  return (await prisma.setting.findUnique({ where: { key: KEY } }))?.value ?? "";
}

/** An empty address turns the notification off. */
export async function saveNotifyEmail(tx: Prisma.TransactionClient, email: string, userId: number) {
  if (!email) { await tx.setting.deleteMany({ where: { key: KEY } }); return; }
  await tx.setting.upsert({ where: { key: KEY }, create: { key: KEY, value: email, updatedById: userId }, update: { value: email, updatedById: userId } });
}

async function send(to: string, subject: string, text: string) {
  const port = Number(process.env.SMTP_PORT) || 587;
  const t = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port, secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" } : undefined,
    connectionTimeout: 10_000, socketTimeout: 15_000,
  });
  await t.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to, subject, text });
}

export const sendTestEmail = (to: string) => send(to, "Finance: test notification", "This is a test. You will get an email like this when an encoder submits a sheet.");

/** Best effort, after the publish has committed: a mail problem must never fail or delay the publish. */
export function notifySheetSubmitted(s: { date: string; no: number; preparedBy: string; moneyRemit: string }): void {
  void (async () => {
    try {
      const to = await getNotifyEmail();
      if (!to || !smtpConfigured()) return;
      await send(to, `Sheet #${s.no} for ${s.date} is waiting for approval`,
        `${s.preparedBy} submitted the sheet for ${s.date} (#${s.no}).\nExpected Money Remit: PHP ${s.moneyRemit}\n\nOpen the app to review and approve it.`);
    } catch (e) {
      console.error("Could not send the submitted-sheet email:", e instanceof Error ? e.message : e);
    }
  })();
}
