import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

/**
 * Creates the two starting accounts. Passwords come from the environment so they
 * never live in the repo:
 *   SEED_ADMIN_PASSWORD=... SEED_ENCODER_PASSWORD=... npm run seed
 * Existing users are left untouched (passwords are not overwritten).
 */
async function ensure(username: string, name: string, role: "ADMIN" | "ENCODER", envKey: string) {
  const password = process.env[envKey];
  if (!password || password.length < 8) throw new Error(`Set ${envKey} (at least 8 characters).`);
  await prisma.user.upsert({
    where: { username },
    update: {},
    create: { username, name, role, passwordHash: await bcrypt.hash(password, 12), mustChangePassword: true },
  });
  console.log(`Ready: ${username} (${role})`);
}

async function main() {
  await ensure("admin", "Admin", "ADMIN", "SEED_ADMIN_PASSWORD");
  await ensure("encoder", "Encoder", "ENCODER", "SEED_ENCODER_PASSWORD");
}

main().finally(() => prisma.$disconnect());
