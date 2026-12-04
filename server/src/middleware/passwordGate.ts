import type { RequestHandler } from "express";

/** Blocks everything behind it until the person has replaced their temporary password. Enforced here, not only in the UI. */
export const requirePasswordChanged: RequestHandler = (req, res, next) => {
  if (req.user?.mustChangePassword) {
    return void res.status(403).json({ error: "Choose your own password before continuing.", code: "PASSWORD_CHANGE_REQUIRED" });
  }
  next();
};
