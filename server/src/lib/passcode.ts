import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";

const KEY = "withdraw_passcode";

export const isPasscodeSet = async () => (await prisma.setting.findUnique({ where: { key: KEY } })) !== null;

/** "unset" when nobody has chosen a passcode yet. */
export async function checkPasscode(given: string): Promise<"ok" | "wrong" | "unset"> {
  const row = await prisma.setting.findUnique({ where: { key: KEY } });
  if (!row) return "unset";
  return (await bcrypt.compare(given, row.value)) ? "ok" : "wrong";
}

export const hashPasscode = (passcode: string) => bcrypt.hash(passcode, 10);

/** Takes the caller's transaction, so the passcode and its audit row are saved together or not at all. */
export async function savePasscode(tx: Prisma.TransactionClient, value: string, userId: number) {
  await tx.setting.upsert({ where: { key: KEY }, create: { key: KEY, value, updatedById: userId }, update: { value, updatedById: userId } });
}
