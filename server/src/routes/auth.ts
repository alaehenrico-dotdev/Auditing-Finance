import bcrypt from "bcryptjs";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { prisma } from "../db.js";
import { loginBody } from "../lib/schemas.js";
import { requireAuth, signToken, wrap } from "../middleware/auth.js";

export const authRouter = Router();

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: { error: "Too many attempts. Try again later." } });

// Compared against when the username does not exist, so response time doesn't reveal valid usernames.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);

authRouter.post("/login", limiter, wrap(async (req, res) => {
  const body = loginBody.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: "Enter your username and password." });
  const user = await prisma.user.findUnique({ where: { username: body.data.username } });
  const ok = await bcrypt.compare(body.data.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !user.active || !ok) return void res.status(401).json({ error: "Wrong username or password." });
  const u = { id: user.id, name: user.name, username: user.username, role: user.role };
  res.json({ token: signToken(u), user: u });
}));

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});
