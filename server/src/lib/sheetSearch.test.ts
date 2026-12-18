import { describe, expect, it } from "vitest";
import { dateRange, sheetSearch } from "./sheetSearch.js";

const branches = (q: string) => (sheetSearch(q)!.OR as unknown[]);

describe("sheetSearch", () => {
  it("ignores an empty box", () => {
    expect(sheetSearch(undefined)).toBeNull();
    expect(sheetSearch("   ")).toBeNull();
  });

  it("searches text fields only for a plain word", () => {
    expect(branches("juan")).toHaveLength(4);
  });

  it("adds an exact date for a real ISO day and ignores an impossible one", () => {
    expect(branches("2026-12-18")).toHaveLength(5);
    expect(branches("2026-02-31")).toHaveLength(4);
  });

  it("adds slip branches for a slip number, narrowed by the prefix", () => {
    const bare = branches("123");
    expect(bare).toHaveLength(6);
    expect(JSON.stringify(bare)).not.toContain("batch");
    expect(JSON.stringify(branches("pn-000123"))).toContain('"kind":"PUMASOK"');
    expect(JSON.stringify(branches("SL 7"))).toContain('"kind":"CASH_ADVANCE"');
  });

  it("caps a very long term", () => {
    const w = sheetSearch("x".repeat(500))!.OR as { remarks: { contains: string } }[];
    expect(w[0]!.remarks.contains).toHaveLength(60);
  });
});

describe("dateRange", () => {
  it("returns null when nothing usable is given", () => {
    expect(dateRange(undefined, undefined)).toBeNull();
    expect(dateRange("nope", "2026-13-40")).toBeNull();
  });
  it("accepts one or both ends", () => {
    expect(dateRange("2026-12-01", undefined)).toEqual({ reportDate: { gte: new Date("2026-12-01T00:00:00.000Z") } });
    expect(dateRange("2026-12-01", "2026-12-31")).toEqual({ reportDate: { gte: new Date("2026-12-01T00:00:00.000Z"), lte: new Date("2026-12-31T00:00:00.000Z") } });
  });
});
