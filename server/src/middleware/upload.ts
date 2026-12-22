import type { RequestHandler } from "express";
import multer from "multer";
import { PROOF_MAX_BYTES, PROOF_MAX_FILES } from "../lib/proofFile.js";

/**
 * Receipts arrive in memory (at most 10 x 5 MB per request) so their real type can be checked before anything is
 * written. Only multipart requests are touched; a JSON request passes straight through.
 */
const receive = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8", // browsers send file names as UTF-8 ("Niño.jpg")
  limits: { fileSize: PROOF_MAX_BYTES, files: PROOF_MAX_FILES, fields: 12, fieldSize: 8 * 1024, parts: 30 },
}).array("proofs", PROOF_MAX_FILES);

/** An upload cut off halfway (a phone losing its signal) is the sender's problem, not a server fault worth an alert. */
export const proofUpload: RequestHandler = (req, res, next) =>
  receive(req, res, (e: unknown) => next(e instanceof Error && !(e instanceof multer.MulterError) ? Object.assign(e, { status: 400 }) : e));
