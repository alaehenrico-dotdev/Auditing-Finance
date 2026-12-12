import type { Request, Response } from "express";
import { audit } from "../lib/audit.js";
import { previousClosing } from "../lib/cashCarry.js";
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

/**
 * A sheet that is still being written takes its starting cash from the latest approved day. That day may have been approved
 * after this sheet was opened or last saved, so the stored figure is refreshed whenever the sheet is read, not only on save.
 * Returns true when it changed something.
 */
export async function syncOpening(id: number, userId: number): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await lockSheet(tx, id);
    const live = await tx.report.findUnique({ where: { id }, select: { status: true, reportDate: true, allowance: true, cashBenta: true, cashIn: true, totalGastos: true, totalRemitted: true, totalWithdrawn: true } });
    if (!live || (live.status !== "DRAFT" && live.status !== "RETURNED")) return false;
    const opening = await previousClosing(tx, live.reportDate, id);
    if (opening === null || opening.equals(live.allowance)) return false;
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
