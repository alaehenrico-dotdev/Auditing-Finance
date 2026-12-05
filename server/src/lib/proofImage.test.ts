import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { optimizeProof, PROOF_MAX_SIDE } from "./proofImage.js";
import { sniffProof } from "./proofFile.js";

const noise = () => {
  const raw = Buffer.alloc(3000 * 2000 * 3);
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 31 + ((i >> 7) & 255)) & 255;
  return sharp(raw, { raw: { width: 3000, height: 2000, channels: 3 } });
};

describe("optimizeProof", () => {
  it("shrinks a camera photo to WebP and turns it upright", async () => {
    // Orientation 6 is a phone held upright: the 3000x2000 pixels must be turned to portrait.
    const src = await noise().withMetadata({ orientation: 6 }).jpeg({ quality: 92 }).toBuffer();
    const out = await optimizeProof(src, sniffProof(src)!);
    expect(out).not.toBeNull();
    expect(out!.kind).toEqual({ mime: "image/webp", ext: "webp" });
    expect(sniffProof(out!.buf)?.mime).toBe("image/webp");
    expect(out!.buf.length).toBeLessThan(src.length);
    const meta = await sharp(out!.buf).metadata();
    expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(PROOF_MAX_SIDE);
    expect(meta.height!).toBeGreaterThan(meta.width!);
  });

  it("drops the hidden camera / location data", async () => {
    const src = await noise().withExif({ IFD0: { Copyright: "secret owner" } }).jpeg({ quality: 92 }).toBuffer();
    expect((await sharp(src).metadata()).exif).toBeDefined();
    const out = await optimizeProof(src, sniffProof(src)!);
    expect((await sharp(out!.buf).metadata()).exif).toBeUndefined();
    expect(out!.buf.includes(Buffer.from("secret owner"))).toBe(false);
  });

  it("keeps a PDF exactly as it arrived", async () => {
    const pdf = Buffer.from("%PDF-1.4 test");
    const out = await optimizeProof(pdf, sniffProof(pdf)!);
    expect(out!.buf).toBe(pdf);
    expect(out!.kind.mime).toBe("application/pdf");
  });

  it("refuses bytes that only start like a photo", async () => {
    const fake = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("not really a jpeg")]);
    expect(await optimizeProof(fake, sniffProof(fake)!)).toBeNull();
  });
});
