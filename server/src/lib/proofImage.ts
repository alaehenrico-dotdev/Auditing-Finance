import sharp from "sharp";
import type { ProofKind } from "./proofFile.js";

/** Receipts are text, so this is plenty to read them. A camera's 4000 px original is never kept. */
export const PROOF_MAX_SIDE = 1600;
export const PROOF_WEBP_QUALITY = 80;

/** A file that has the first bytes of a photo but cannot actually be decoded as one. */
export class BadImage extends Error {
  constructor(public file: string) {
    super(`"${file}" is not a valid photo.`);
  }
}

/**
 * Normalises one uploaded receipt before it is stored. A photo is turned upright (from its camera rotation), shrunk to at
 * most 1600 px on its long side and saved as WebP, which is about a third smaller than the same JPEG. Everything hidden in
 * the file (GPS position, camera and phone details) is dropped. A PDF is kept exactly as it arrived.
 * Returns null when the bytes are not a decodable image.
 */
export async function optimizeProof(buf: Buffer, kind: ProofKind): Promise<{ buf: Buffer; kind: ProofKind } | null> {
  if (kind.mime === "application/pdf") return { buf, kind };
  try {
    const out = await sharp(buf, { limitInputPixels: 100_000_000, failOn: "error" })
      .rotate()
      .resize({ width: PROOF_MAX_SIDE, height: PROOF_MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: PROOF_WEBP_QUALITY })
      .toBuffer();
    return { buf: out, kind: { mime: "image/webp", ext: "webp" } };
  } catch {
    return null;
  }
}
