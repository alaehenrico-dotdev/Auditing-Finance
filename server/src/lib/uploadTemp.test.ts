import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { UPLOAD_TMP_DIR, acquireProcessing, newTempName, readUpload, removeTempFiles, sniffUpload } from "./uploadTemp.js";

// The real config needs JWT_SECRET and friends, which CI does not have; only the receipts folder matters here.
vi.mock("../config.js", () => ({ config: { uploadDir: mkdtempSync(join(tmpdir(), "finance-test-")) } }));

const fake = (bytes: Buffer) => {
  const path = join(UPLOAD_TMP_DIR, newTempName());
  writeFileSync(path, bytes);
  return { path } as Express.Multer.File;
};

describe("uploadTemp", () => {
  it("reads the type from the first bytes and removes the file afterwards", async () => {
    const f = fake(Buffer.from("%PDF-1.7\nrest of the file"));
    expect((await sniffUpload(f))?.mime).toBe("application/pdf");
    expect((await readUpload(f)).length).toBe(25);
    await removeTempFiles([f]);
    await expect(readUpload(f)).rejects.toThrow();
  });
  it("refuses a file that is not a photo or PDF, and an empty one", async () => {
    const f = fake(Buffer.from("<html>"));
    const empty = fake(Buffer.alloc(0));
    expect(await sniffUpload(f)).toBeNull();
    expect(await sniffUpload(empty)).toBeNull();
    await removeTempFiles([f, empty]);
  });
  it("lets only three uploads be processed at once, the rest wait their turn", async () => {
    const r = await Promise.all([acquireProcessing(), acquireProcessing(), acquireProcessing()]);
    let fourth = false;
    const p = acquireProcessing().then((rel) => { fourth = true; return rel; });
    await new Promise((x) => setTimeout(x, 20));
    expect(fourth).toBe(false);
    r[0]();
    r[0](); // releasing twice must not free a second slot
    const rel4 = await p;
    expect(fourth).toBe(true);
    [r[1], r[2], rel4].forEach((x) => x());
  });
});
