import type { AlertMail } from "./mailTemplate.js";

export interface WaitingSheet { id: number; date: string; preparedBy: string; publishedAt: Date }

const DAY_MS = 86_400_000;
const longDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** The morning email for the admin, or null when there is nothing to say (no email on a quiet day). */
export function digestMail(missing: string[], waiting: WaitingSheet[], now: Date, appUrl: string): AlertMail | null {
  if (missing.length === 0 && waiting.length === 0) return null;
  const items = [
    ...missing.map((d) => ({ text: `No sheet submitted for ${longDay(d)}`, path: "/admin/monitoring" })),
    ...waiting.map((w) => {
      const days = Math.max(1, Math.floor((now.getTime() - w.publishedAt.getTime()) / DAY_MS));
      return { text: `${longDay(w.date)} by ${w.preparedBy} has waited ${days} day${days > 1 ? "s" : ""} for approval`, path: `/admin/reports/${w.id}` };
    }),
  ];
  const parts = [missing.length ? `${missing.length} day${missing.length > 1 ? "s" : ""} without a sheet` : "", waiting.length ? `${waiting.length} sheet${waiting.length > 1 ? "s" : ""} waiting` : ""].filter(Boolean);
  return { badge: "Needs a look", tone: "warn", title: parts.join(" and "), intro: "From this morning's check of the daily sheets.", items, appUrl };
}
