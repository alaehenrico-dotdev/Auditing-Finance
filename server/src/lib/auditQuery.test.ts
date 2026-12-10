import { describe, expect, it } from "vitest";
import { auditFilters, auditWhere, briefDetail } from "./auditQuery.js";

const parse = (q: Record<string, string>) => auditFilters.parse(q);

describe("auditQuery", () => {
  it("defaults to the first page of 20 and caps the page size", () => {
    expect(parse({})).toMatchObject({ offset: 0, limit: 20 });
    expect(auditFilters.safeParse({ limit: "500" }).success).toBe(false);
  });

  it("rejects a malformed date", () => {
    expect(auditFilters.safeParse({ from: "12/31/2026" }).success).toBe(false);
  });

  it("filters a day in Philippine time, end exclusive", () => {
    const w = auditWhere(parse({ from: "2026-12-01", to: "2026-12-01" }), []);
    expect(w.createdAt).toEqual({ gte: new Date("2026-11-30T16:00:00Z"), lt: new Date("2026-12-01T16:00:00Z") });
  });

  it("hides the history of sheets still in draft, but not other entities", () => {
    expect(auditWhere(parse({}), [4, 9]).NOT).toEqual({ entity: "Report", entityId: { in: [4, 9] } });
    expect(auditWhere(parse({}), []).NOT).toBeUndefined();
  });

  it("keeps only the totals of a publish snapshot", () => {
    const d = JSON.stringify({ totals: { remit: "10.00" }, lines: [1, 2, 3] });
    expect(briefDetail("PUBLISH", d)).toEqual({ totals: { remit: "10.00" } });
  });

  it("shortens a very large entry and tolerates bad JSON", () => {
    expect(briefDetail("SAVE", JSON.stringify({ x: "a".repeat(2000) }))).toEqual({ note: "Large entry, shortened here." });
    expect(briefDetail("SAVE", "{oops")).toBeNull();
    expect(briefDetail("SAVE", null)).toBeNull();
  });
});
