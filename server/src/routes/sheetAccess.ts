import type { Prisma } from "@prisma/client";
import type { Request, Response } from "express";
import { audit } from "../lib/audit.js";
import { startingFor } from "../lib/cashCarry.js";
import { expectedRemit } from "../lib/reportMath.js";
import { lockSheet } from "../lib/sheetLock.js";
import { prisma } from "../db.js";
import { reportInclude } from "../lib/reportDto.js";
import type { Check } from "../lib/workflow.js";

export const fail = (res: Response, status: number, error: string, extra?: object) => void res.status(status).json({ error, ...extra });
export const denied = (res: Response, c: Check) => (c.ok ? false : (fail(res, 409, c.reason), true));

export async function load(id: number) {
  return prisma.report.findUnique({ where: { id }, include: reportInclude });
}

type Db = { report: Prisma.TransactionClient["report"] };

/** The new starting cash for a sheet still being written, or null when it already has the right one (or the person types it). */
async function openingChange(db: Db, id: number) {
  const live = await db.report.findUnique({ where: { id }, select: { status: true, reportDate: true, allowance: true, startingChoice: true, cashBenta: true, cashIn: true, totalGastos: true, totalRemitted: true, totalWithdrawn: true } });
  if (!live || (live.status !== "DRAFT" && live.status !== "RETURNED")) return null;
  const { mode, amount } = await startingFor(db, { ...live, id });
  return mode === "OPEN" || mode === "MANUAL" || amount.equals(live.allowance) ? null : { live, opening: amount };
}

/**
 * A sheet that is still being written takes its starting cash from the previous sheet (approved, or not approved yet).
 * That sheet may have changed after this one was opened or last saved, so the stored figure is refreshed whenever the sheet is read, not only on save.
 * The usual case (nothing to change) is answered without taking the sheet lock. Returns true when it changed something.
 */
export async function syncOpening(id: number, userId: number): Promise<boolean> {
  if (!(await openingChange(prisma, id))) return false;
  return prisma.$transaction(async (tx) => {
    await lockSheet(tx, id);
    const change = await openingChange(tx, id);
    if (!change) return false;
    const { live, opening } = change;
    await tx.report.update({ where: { id }, data: { allowance: opening, moneyRemit: expectedRemit({ ...live, allowance: opening }) } });
    await audit(tx, userId, "OPENING", id, { from: live.allowance.toFixed(2), to: opening.toFixed(2) });
    return true;
  }, { timeout: 15_000 });
}

/** Loads the report named in the URL and applies who-can-see-what; sends the error itself if not allowed. */
export async function loadVisible(req: Request, res: Response) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return void fail(res, 400, "Bad report id.");
  let r = await load(id);
  const u = req.user!;
  // Admins never see drafts: a sheet is not the admin's business until it is published.
  const visible = r && (u.role === "ADMIN" ? r.status !== "DRAFT" : r.preparedById === u.id);
  if (!r || !visible) return void fail(res, 404, "Report not found.");
  if ((r.status === "DRAFT" || r.status === "RETURNED") && u.role === "ENCODER" && (await syncOpening(r.id, u.id))) r = (await load(id)) ?? r;
  return r;
}
