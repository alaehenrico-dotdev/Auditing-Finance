import type { RequestHandler } from "express";
import multer from "multer";
import { PROOF_MAX_BYTES } from "../lib/proofFile.js";
import { UPLOAD_TMP_DIR, acquireProcessing, newTempName, removeTempFiles } from "../lib/uploadTemp.js";

/**
 * Receipts are streamed to a temporary folder (5 MB each, any number of files), so a big batch costs disk, not memory.
 * Their real type is checked from the first bytes before anything is stored, and the route reads one file at a time.
 * The temporary files are removed when the request ends, however it ends. Only multipart requests are touched; a JSON
 * request passes straight through.
 */
const receive = multer({
  storage: multer.diskStorage({ destination: UPLOAD_TMP_DIR, filename: (_req, _file, cb) => cb(null, newTempName()) }),
  defParamCharset: "utf8", // browsers send file names as UTF-8 ("Niño.jpg")
  limits: { fileSize: PROOF_MAX_BYTES, fields: 12, fieldSize: 8 * 1024 },
}).array("proofs");

/** An upload cut off halfway (a phone losing its signal) is the sender's problem, not a server fault worth an alert. */
export const proofUpload: RequestHandler = (req, res, next) =>
  receive(req, res, (e: unknown) => {
    if (e) return next(e instanceof Error && !(e instanceof multer.MulterError) ? Object.assign(e, { status: 400 }) : e);
    const files = Array.isArray(req.files) ? req.files : [];
    if (!files.length) return next();
    // Heavy work (decoding and shrinking photos) is limited to a few requests at once; the others wait in line.
    void acquireProcessing().then((release) => {
      res.once("close", () => {
        release();
        void removeTempFiles(files);
      });
      next();
    });
  });
