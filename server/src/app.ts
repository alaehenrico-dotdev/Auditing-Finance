import cors from "cors";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { config } from "./config.js";
import type { NextFunction, Request, Response } from "express";
import { isDbBusy } from "./lib/dbBusy.js";
import { alertServerError } from "./lib/systemAlerts.js";
import { requestTrace } from "./middleware/requestTrace.js";
import { auditRouter } from "./routes/audit.js";
import { backupsRouter } from "./routes/backups.js";
import { resetRouter } from "./routes/reset.js";
import { authRouter } from "./routes/auth.js";
import { captureRouter } from "./routes/capture.js";
import { exportsRouter } from "./routes/exports.js";
import { flowRouter } from "./routes/flow.js";
import { sheetPdfRouter } from "./routes/sheetPdf.js";
import { owedRouter } from "./routes/owed.js";
import { periodRouter } from "./routes/period.js";
import { health } from "./routes/health.js";
import { dashboardRouter } from "./routes/dashboard.js";
import { notifyRouter } from "./routes/notify.js";
import { passcodeRouter } from "./routes/passcode.js";
import { proofsRouter } from "./routes/proofs.js";
import { reportsRouter } from "./routes/reports.js";
import { slipsRouter } from "./routes/slips.js";
import { formPrintsRouter } from "./routes/formPrints.js";
import multer from "multer";

export function createApp() {
  const app = express();
  if (config.trustProxy) app.set("trust proxy", /^\d+$/.test(config.trustProxy) ? Number(config.trustProxy) : config.trustProxy);
  app.use(requestTrace);
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigin, credentials: true }));
  app.use(express.json({ limit: "1mb" }));

  app.use("/health", health);
  // A generous ceiling per address for everything else; login has its own, stricter limits.
  app.use("/api", rateLimit({ windowMs: 5 * 60 * 1000, limit: 1500, standardHeaders: true, legacyHeaders: false, message: { error: "Too many requests. Slow down and try again." } }));
  // Money figures and receipts must not stay in the browser's cache on a shared computer.
  app.use("/api", (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
  app.use("/api/auth", authRouter);
  // The phone side of QR receipt capture: no login, one random expiring token per line.
  app.use("/api/capture", captureRouter);
  app.use("/api/reports", periodRouter);
  app.use("/api/reports", owedRouter);
  app.use("/api/reports", sheetPdfRouter);
  app.use("/api/reports", reportsRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use("/api/slips", slipsRouter);
  app.use("/api/form-prints", formPrintsRouter);
  app.use("/api/audit", auditRouter);
  app.use("/api/backups", backupsRouter);
  app.use("/api/reset", resetRouter);
  app.use("/api/exports", exportsRouter);
  app.use("/api/flow", flowRouter);
  app.use("/api/passcode", passcodeRouter);
  app.use("/api/notify", notifyRouter);
  app.use("/api/proofs", proofsRouter);

  app.use("/api", (_req, res) => void res.status(404).json({ error: "Not found." }));
  // Last: never leak internals (stack traces, SQL) to the browser.
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    // Bad client input (broken JSON, body too large) is the caller's mistake, not a server fault.
    const { status, type } = err as { status?: number; type?: string };
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") return void res.status(413).json({ error: "A receipt is too large. The limit is 5 MB per file." });
      return void res.status(400).json({ error: "The upload could not be read. Attach photos or PDFs only." });
    }
    if (type === "entity.parse.failed") return void res.status(400).json({ error: "The request was not valid JSON." });
    if (type === "entity.too.large" || status === 413) return void res.status(413).json({ error: "The request is too large." });
    // Anything else Express itself refused (a malformed address, an unknown charset, a cut-off upload).
    if (status !== undefined && status >= 400 && status < 500) return void res.status(status).json({ error: "The request could not be read." });
    console.error(`[${req.ref}]`, err);
    alertServerError(req.method, req.path, err, req.ref);
    if (isDbBusy(err)) return void res.status(503).setHeader("Retry-After", "5").json({ error: "The system is busy right now. Wait a moment and try again." });
    res.status(500).json({ error: `Something went wrong on the server. Reference: ${req.ref}` });
  });

  return app;
}
