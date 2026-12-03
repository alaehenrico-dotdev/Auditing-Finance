import cors from "cors";
import express from "express";
import helmet from "helmet";
import { config } from "./config.js";
import type { NextFunction, Request, Response } from "express";
import { authRouter } from "./routes/auth.js";
import { health } from "./routes/health.js";
import { reportsRouter } from "./routes/reports.js";

export function createApp() {
  const app = express();
  if (config.trustProxy) app.set("trust proxy", /^\d+$/.test(config.trustProxy) ? Number(config.trustProxy) : config.trustProxy);
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigin, credentials: true }));
  app.use(express.json({ limit: "1mb" }));

  app.use("/health", health);
  app.use("/api/auth", authRouter);
  app.use("/api/reports", reportsRouter);

  app.use("/api", (_req, res) => void res.status(404).json({ error: "Not found." }));
  // Last: never leak internals (stack traces, SQL) to the browser.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    // Bad client input (broken JSON, body too large) is the caller's mistake, not a server fault.
    const { status, type } = err as { status?: number; type?: string };
    if (type === "entity.parse.failed") return void res.status(400).json({ error: "The request was not valid JSON." });
    if (type === "entity.too.large" || status === 413) return void res.status(413).json({ error: "The request is too large." });
    console.error(err);
    res.status(500).json({ error: "Something went wrong on the server." });
  });

  return app;
}
