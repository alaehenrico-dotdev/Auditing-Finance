import type { Request, Response } from "express";
import { prisma } from "../db.js";
import { reportInclude } from "../lib/reportDto.js";
import type { Check } from "../lib/workflow.js";

export const fail = (res: Response, status: number, error: string, extra?: object) => void res.status(status).json({ error, ...extra });
export const denied = (res: Response, c: Check) => (c.ok ? false : (fail(res, 409, c.reason), true));

export async function load(id: number) {
  return prisma.report.findUnique({ where: { id }, include: reportInclude });
}

/** Loads the report named in the URL and applies who-can-see-what; sends the error itself if not allowed. */
export async function loadVisible(req: Request, res: Response) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return void fail(res, 400, "Bad report id.");
  const r = await load(id);
  const u = req.user!;
  // Admins never see drafts: a sheet is not the admin's business until it is published.
  const visible = r && (u.role === "ADMIN" ? r.status !== "DRAFT" : r.preparedById === u.id);
  if (!r || !visible) return void fail(res, 404, "Report not found.");
  return r;
}
