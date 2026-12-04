import { createHash, randomBytes } from "node:crypto";
import { access, constants, mkdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { config } from "../config.js";
import { STORED_NAME, type ProofKind } from "./proofFile.js";

/** Called at startup: creates the folder and fails fast if the service cannot write to it. */
export async function ensureUploadDir() {
  await mkdir(config.uploadDir, { recursive: true });
  await access(config.uploadDir, constants.W_OK);
}

/** Writes one receipt under a random name. "wx" refuses to overwrite an existing file. */
export async function writeProof(buf: Buffer, kind: ProofKind) {
  const storedName = `${randomBytes(16).toString("hex")}.${kind.ext}`;
  await writeFile(join(config.uploadDir, storedName), buf, { flag: "wx", mode: 0o640 });
  return { storedName, sha256: createHash("sha256").update(buf).digest("hex") };
}

/** Cleanup for a save that did not go through. Receipts that reached the database are never removed. */
export async function removeFiles(names: string[]) {
  await Promise.all(names.filter((n) => STORED_NAME.test(n)).map((n) => unlink(join(config.uploadDir, n)).catch(() => undefined)));
}

export function proofPath(storedName: string): string {
  if (!STORED_NAME.test(storedName)) throw new Error("Unexpected stored file name");
  return join(config.uploadDir, storedName);
}
