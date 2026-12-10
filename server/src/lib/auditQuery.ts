import type { Prisma } from "@prisma/client";
import { z } from "zod";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-31.");

export const auditFilters = z.object({
  userId: z.coerce.number().int().positive().optional(),
  action: z.string().trim().min(1).max(40).optional(),
  entity: z.string().trim().min(1).max(40).optional(),
  from: day.optional(),
  to: day.optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type AuditFilters = z.infer<typeof auditFilters>;

// The business runs on Philippine time, so a filter day starts and ends there.
const dayStart = (d: string) => new Date(`${d}T00:00:00+08:00`);
const dayEnd = (d: string) => new Date(dayStart(d).getTime() + 86_400_000);

/** draftIds: sheets still in DRAFT. Admins never see those, so their history stays hidden too. */
export function auditWhere(f: AuditFilters, draftIds: number[]): Prisma.AuditLogWhereInput {
  const created: Prisma.DateTimeFilter = {};
  if (f.from) created.gte = dayStart(f.from);
  if (f.to) created.lt = dayEnd(f.to);
  return {
    ...(f.userId ? { userId: f.userId } : {}),
    ...(f.action ? { action: f.action } : {}),
    ...(f.entity ? { entity: f.entity } : {}),
    ...(f.from || f.to ? { createdAt: created } : {}),
    ...(draftIds.length ? { NOT: { entity: "Report", entityId: { in: draftIds } } } : {}),
  };
}

const MAX_DETAIL = 1500;

/** Publish snapshots hold a whole sheet, so the list keeps only the totals; anything else is capped. */
export function briefDetail(action: string, detail: string | null): unknown {
  if (!detail) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(detail); } catch { return null; }
  if (action === "PUBLISH") return { totals: (parsed as { totals?: unknown }).totals };
  return JSON.stringify(parsed).length > MAX_DETAIL ? { note: "Large entry, shortened here." } : parsed;
}
