import { describe, expect, it } from "vitest";
import { adjustReason } from "./cashCarry.js";

const day = (d: string) => new Date(`${d}T00:00:00.000Z`);

describe("adjustReason: withdraw / deposit on an approved sheet", () => {
  it("is not a question for sheets that are not approved", () => {
    expect(adjustReason("PUBLISHED", [{ status: "APPROVED", reportDate: day("2026-12-10") }])).toBe("");
  });
  it("allows the latest approved sheet", () => {
    expect(adjustReason("APPROVED", [])).toBe("");
  });
  it("refuses an approved sheet when a later one is approved", () => {
    expect(adjustReason("APPROVED", [{ status: "APPROVED", reportDate: day("2026-12-11") }])).toMatch(/latest approved/);
  });
  it("refuses while a later published sheet already took the old closing cash", () => {
    expect(adjustReason("APPROVED", [{ status: "PUBLISHED", reportDate: day("2026-12-11") }])).toMatch(/2026-12-11.*published/);
  });
});
