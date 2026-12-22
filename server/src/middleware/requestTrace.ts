import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";
import { safePath } from "../lib/systemAlerts.js";

declare module "express-serve-static-core" {
  interface Request { ref?: string }
}

const SLOW_MS = 3000;

/** Gives every request a short reference. It is shown with an unexpected error and logged, so one report can be found in the log. */
export const requestTrace: RequestHandler = (req, res, next) => {
  const ref = randomUUID().slice(0, 8);
  const path = safePath(req.originalUrl.split("?")[0]!);
  const started = performance.now();
  req.ref = ref;
  res.setHeader("X-Request-Id", ref);
  res.on("finish", () => {
    const ms = Math.round(performance.now() - started);
    if (res.statusCode >= 500 || ms >= SLOW_MS) console.warn(JSON.stringify({ ref, method: req.method, path, status: res.statusCode, ms, userId: req.user?.id }));
  });
  next();
};
