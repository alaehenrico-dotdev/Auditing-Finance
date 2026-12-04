import { describe, expect, it } from "vitest";
import { STORED_NAME, displayName, sniffProof } from "./proofFile.js";

const bytes = (...n: number[]) => Buffer.from(n);

describe("sniffProof", () => {
  it("recognises JPEG, PNG, WebP and PDF by content", () => {
    expect(sniffProof(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0))?.mime).toBe("image/jpeg");
    expect(sniffProof(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))?.mime).toBe("image/png");
    expect(sniffProof(Buffer.from("RIFF\0\0\0\0WEBPVP8 "))?.mime).toBe("image/webp");
    expect(sniffProof(Buffer.from("%PDF-1.7\n"))?.mime).toBe("application/pdf");
  });
  it("refuses everything else, whatever it is named", () => {
    expect(sniffProof(Buffer.from("<html><script>alert(1)</script>"))).toBeNull();
    expect(sniffProof(Buffer.from("MZ\x90\x00"))).toBeNull(); // Windows executable
    expect(sniffProof(Buffer.from("GIF89a"))).toBeNull();
    expect(sniffProof(Buffer.alloc(0))).toBeNull();
    expect(sniffProof(Buffer.from("RIFF\0\0\0\0WAVEfmt "))).toBeNull();
  });
});

describe("names", () => {
  it("strips paths and control characters from the display name", () => {
    expect(displayName("..\..\evil/receipt.jpg")).toBe("receipt.jpg");
    expect(displayName("a<b>:c.png")).toBe("abc.png");
    expect(displayName("")).toBe("receipt");
  });
  it("only accepts server-generated stored names", () => {
    expect(STORED_NAME.test("0123456789abcdef0123456789abcdef.jpg")).toBe(true);
    for (const bad of ["../x.jpg", "0123456789abcdef0123456789abcdef.exe", "x.jpg", "0123456789abcdef0123456789abcdef.jpg/../a"]) expect(STORED_NAME.test(bad)).toBe(false);
  });
});
