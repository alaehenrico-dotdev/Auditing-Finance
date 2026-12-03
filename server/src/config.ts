import "dotenv/config";

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable: ${name}`);
  return v;
}

/** A guessable signing secret lets anyone mint a login token, so a short one stops the server from starting. */
function strongSecret(name: string): string {
  const v = required(name);
  if (v.length < 32) throw new Error(`${name} must be at least 32 characters. Generate one with: node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`);
  return v;
}

export const config = {
  port: Number(process.env.PORT ?? 4100),
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5174",
  jwtSecret: strongSecret("JWT_SECRET"),
  /** Set when the API sits behind a reverse proxy (hops, or "loopback") so rate limits see the real client IP. */
  trustProxy: process.env.TRUST_PROXY,
};
