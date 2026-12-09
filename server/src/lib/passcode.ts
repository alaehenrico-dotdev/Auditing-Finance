import bcrypt from "bcryptjs";
import { prisma } from "../db.js";

const KEY = "withdraw_passcode";

export const isPasscodeSet = async () => (await prisma.setting.findUnique({ where: { key: KEY } })) !== null;

/** "unset" when nobody has chosen a passcode yet. */
export async function checkPasscode(given: string): Promise<"ok" | "wrong" | "unset"> {
  const row = await prisma.setting.findUnique({ where: { key: KEY } });
  if (!row) return "unset";
  return (await bcrypt.compare(given, row.value)) ? "ok" : "wrong";
}

export async function savePasscode(newPasscode: string, userId: number) {
  const value = await bcrypt.hash(newPasscode, 10);
  await prisma.setting.upsert({ where: { key: KEY }, create: { key: KEY, value, updatedById: userId }, update: { value, updatedById: userId } });
}
