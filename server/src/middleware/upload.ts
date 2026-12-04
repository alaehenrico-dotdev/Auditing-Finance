import multer from "multer";
import { PROOF_MAX_BYTES, PROOF_MAX_FILES } from "../lib/proofFile.js";

/**
 * Receipts arrive in memory (at most 3 x 5 MB per request) so their real type can be checked before anything is
 * written. Only multipart requests are touched; a JSON request passes straight through.
 */
export const proofUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: PROOF_MAX_BYTES, files: PROOF_MAX_FILES, fields: 12, fieldSize: 8 * 1024, parts: 20 },
}).array("proofs", PROOF_MAX_FILES);
