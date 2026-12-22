import nodemailer from "nodemailer";
import type { Prisma } from "@prisma/client";
import { config } from "../config.js";
import { prisma } from "../db.js";
import { withRetry } from "./retry.js";
import { alertEmail, sheetSubmittedEmail, testEmail, type AlertMail, type SubmittedSheet } from "./mailTemplate.js";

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

async function send(to: string, mail: { subject: string; text: string; html: string }) {
  const port = Number(process.env.SMTP_PORT) || 587;
  const t = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port, secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" } : undefined,
    connectionTimeout: 10_000, socketTimeout: 15_000,
  });
  await t.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to, ...mail });
}

export const sendTestEmail = (to: string) => send(to, testEmail());

const appUrl = () => (process.env.APP_URL || config.corsOrigin).replace(/\/+$/, "");

const MAIL_RETRY_MS = [5_000, 60_000];
/** A 5xx answer is the mail server's final no (wrong password, no such address); anything else may pass. */
const mayPass = (e: unknown) => ((e as { responseCode?: number }).responseCode ?? 0) < 500;

/** Best effort: a mail problem must never fail or delay what triggered it. Nothing is sent without an address and SMTP_HOST. Resolves to whether it was sent. */
async function notifyAdmin(build: (appUrl: string) => { subject: string; text: string; html: string }, what: string): Promise<boolean> {
  try {
    const to = await getNotifyEmail();
    if (!to || !smtpConfigured()) return false;
    await withRetry(() => send(to, build(appUrl())), MAIL_RETRY_MS, mayPass);
    return true;
  } catch (e) {
    console.error(`Could not send the ${what} email:`, e instanceof Error ? e.message : e);
    return false;
  }
}

/** After the publish has committed. */
export function notifySheetSubmitted(s: Omit<SubmittedSheet, "appUrl">): void {
  void notifyAdmin((url) => sheetSubmittedEmail({ ...s, appUrl: url }), "submitted-sheet");
}

export const sendAlert = (build: (appUrl: string) => AlertMail, what: string) => notifyAdmin((url) => alertEmail(build(url)), what);
