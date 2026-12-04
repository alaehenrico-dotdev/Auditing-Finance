import { describe, expect, it } from "vitest";
import { formatSlip, parseSlip, slipState, suggestSlips } from "./slips";

describe("parseSlip / formatSlip", () => {
  it("round-trips and accepts what people type", () => {
    expect(formatSlip(42)).toBe("SL-000042");
    for (const t of ["42", "000042", "SL-000042", "sl 42", " 42 "]) expect(parseSlip(t)).toBe(42);
    for (const t of ["", "x", "SL-", "4.2", "0", "SL-12-3"]) expect(parseSlip(t)).toBeNull();
  });
});

describe("suggestSlips", () => {
  const unused = [3, 4, 5, 12, 31, 120, 512, 1200];
  it("offers the lowest unused numbers when nothing is typed", () => {
    expect(suggestSlips(unused, "", new Set(), 3)).toEqual([3, 4, 5]);
  });
  it("puts numbers that start with the typed digits first, then ones that contain them", () => {
    expect(suggestSlips(unused, "12")).toEqual([12, 120, 1200, 512]);
  });
  it("ignores the SL- prefix and leading zeros", () => {
    expect(suggestSlips(unused, "SL-0000")).toEqual(suggestSlips(unused, ""));
    expect(suggestSlips(unused, "SL-000031")).toEqual([31]);
  });
  it("skips slips already chosen on other lines and respects the limit", () => {
    expect(suggestSlips(unused, "12", new Set([120]))).toEqual([12, 1200, 512]);
    expect(suggestSlips(unused, "1", new Set(), 2)).toEqual([12, 120]);
  });
  it("finds nothing when no slip matches", () => {
    expect(suggestSlips(unused, "999")).toEqual([]);
  });
});

describe("slipState", () => {
  const unused = new Set([5, 6]);
  it("says what is wrong with the typed number", () => {
    expect(slipState("", unused)).toBe("empty");
    expect(slipState("SL-000005", null)).toBe("unknown"); // list not loaded: claim nothing
    expect(slipState("abc", unused)).toBe("invalid");
    expect(slipState("SL-000005", unused)).toBe("ok");
    expect(slipState("7", unused)).toBe("unavailable");
    expect(slipState("5", unused, new Set([5]))).toBe("duplicate");
  });
});
