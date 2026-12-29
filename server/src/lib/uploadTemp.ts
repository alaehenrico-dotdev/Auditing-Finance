import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { open, readFile, readdir, stat, unlink } from "node:fs/promises";
import { join } from "node:path";
import { config } from "../config.js";
import { sniffProof, type ProofKind } from "./proofFile.js";

/**
 * Receipts being uploaded wait here, on disk, until they are checked and stored. It sits inside the receipts folder, not in
 * the system temp folder: that one is shared with other accounts and is often memory-backed (tmpfs), which would bring back
 * the memory problem. Only the service account can open it (0700). Nothing in it is kept: each request removes its own
 * files when it ends, and leftovers of a crash are swept at startup. Backups list receipts from the database, never from here.
 */
export const UPLOAD_TMP_DIR = join(config.uploadDir, ".incoming");
mkdirSync(UPLOAD_TMP_DIR, { recursive: true, mode: 0o700 });
chmodSync(UPLOAD_TMP_DIR, 0o700);

export const newTempName = () => `${randomBytes(16).toString("hex")}.part`;

/** What an uploaded file really is, from its first bytes only (the file is not loaded into memory). */
export async function sniffUpload(file: Express.Multer.File): Promise<ProofKind | null> {
  const fh = await open(file.path, "r");
  try {
    const head = Buffer.alloc(16);
    const { bytesRead } = await fh.read(head, 0, 16, 0);
    return sniffProof(head.subarray(0, bytesRead));
  } finally {
    await fh.close();
  }
}

/** One file at a time (5 MB at most), so memory use does not grow with how many files were sent. */
export const readUpload = (file: Express.Multer.File): Promise<Buffer> => readFile(file.path);

export async function removeTempFiles(files: Express.Multer.File[]) {
  await Promise.all(files.map((f) => unlink(f.path).catch(() => undefined)));
}

/** Startup sweep: temp files older than an hour belong to a request that no longer exists. */
export async function sweepUploadTmp() {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const name of await readdir(UPLOAD_TMP_DIR).catch(() => [])) {
    const p = join(UPLOAD_TMP_DIR, name);
    const s = await stat(p).catch(() => null);
    if (s?.isFile() && s.mtimeMs < cutoff) await unlink(p).catch(() => undefined);
  }
}

/** At most this many uploads are decoded and re-encoded at the same time; the rest wait their turn. */
const MAX_PROCESSING = 3;
let active = 0;
const waiting: (() => void)[] = [];
export async function acquireProcessing(): Promise<() => void> {
  if (active >= MAX_PROCESSING) await new Promise<void>((resolve) => waiting.push(resolve));
  else active++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = waiting.shift();
    if (next) next(); // the slot passes straight to the next in line
    else active--;
  };
}
