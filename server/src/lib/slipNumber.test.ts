import { describe, expect, it } from "vitest";
import { formatSlip, parseSlipNumber } from "./slipNumber.js";

describe("slip numbers", () => {
  it("formats with a fixed width", () => {
    expect(formatSlip(7)).toBe("SL-000007");
    expect(formatSlip(123456)).toBe("SL-123456");
  });
  it("prints a Pumasok na Pera slip with its own prefix", () => {
    expect(formatSlip(7, "PUMASOK")).toBe("PN-000007");
  });
  it("parses what people type", () => {
    for (const t of ["123", "000123", "SL-000123", "sl-123", "SL 123", " 123 ", "PN-000123", "pn 123"]) expect(parseSlipNumber(t)).toBe(123);
  });
  it("rejects everything else", () => {
    for (const t of ["", "abc", "SL-", "12.5", "-4", "0", "1e3", "99999999999", "SL-12-3"]) expect(parseSlipNumber(t)).toBeNull();
  });
});
