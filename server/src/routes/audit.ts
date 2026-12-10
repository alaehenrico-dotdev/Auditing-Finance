import { Router } from "express";
import { prisma } from "../db.js";
import { auditFilters, auditWhere, briefDetail } from "../lib/auditQuery.js";
import { requireAuth, requireRole, wrap } from "../middleware/auth.js";
import { requirePasswordChanged } from "../middleware/passwordGate.js";

/** Read-only view of the whole audit trail for admins. Nothing here writes, and the table stays append-only. */
export const auditRouter = Router();
auditRouter.use(requireAuth, requirePasswordChanged, requireRole("ADMIN"));

auditRouter.get("/", wrap(async (req, res) => {
  const f = auditFilters.safeParse(req.query);
  if (!f.success) return void res.status(400).json({ error: f.error.issues[0]?.message ?? "Check the filters." });
  const drafts = await prisma.report.findMany({ where: { status: "DRAFT" }, select: { id: true } });
  const where = auditWhere(f.data, drafts.map((d) => d.id));
  const [rows, total] = await Promise.all([
    prisma.auditLog.findMany({
      where, skip: f.data.offset, take: f.data.limit, orderBy: { id: "desc" },
      include: { user: { select: { name: true, username: true } } },
    }),
    prisma.auditLog.count({ where }),
  ]);
  res.json({
    total,
    events: rows.map((e) => ({
      id: e.id, at: e.createdAt.toISOString(), by: e.user.name, username: e.user.username,
      action: e.action, entity: e.entity, entityId: e.entityId, detail: briefDetail(e.action, e.detail),
    })),
  });
}));

/** What the filter boxes offer: the people and actions that actually appear in the trail. */
auditRouter.get("/facets", wrap(async (_req, res) => {
  const [users, actions] = await Promise.all([
    prisma.user.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.auditLog.findMany({ select: { action: true }, distinct: ["action"], orderBy: { action: "asc" } }),
  ]);
  res.json({ users, actions: actions.map((a) => a.action) });
}));
