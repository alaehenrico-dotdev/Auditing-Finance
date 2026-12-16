import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { adjustReason, decideStarting } from "./cashCarry.js";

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
  it("refuses while a later submitted sheet already took the old closing cash", () => {
    expect(adjustReason("APPROVED", [{ status: "PUBLISHED", reportDate: day("2026-12-11") }])).toMatch(/2026-12-11.*submitted/);
  });
});

describe("decideStarting: where the starting cash comes from", () => {
  const dec = (v: string) => new Prisma.Decimal(v);
  const approved = { kind: "APPROVED" as const, date: day("2026-12-15"), amount: dec("900") };
  const published = { kind: "UNAPPROVED" as const, date: day("2026-12-15"), amount: dec("1200") };

  it("takes the typed figure on the first sheet", () => {
    expect(decideStarting(null, null, null, dec("500"))).toMatchObject({ mode: "OPEN", amount: dec("500") });
  });
  it("carries the approved sheet's cash and ignores a typed figure", () => {
    expect(decideStarting(approved, null, null, dec("5"))).toMatchObject({ mode: "CARRIED", amount: dec("900"), choice: null });
  });
  it("waits for a choice while the previous sheet is not approved", () => {
    expect(decideStarting(published, null, null, dec("0"))).toMatchObject({ mode: "CHOOSE", amount: dec("0") });
  });
  it("uses the unapproved sheet's Money Remit when asked", () => {
    expect(decideStarting(published, "PREVIOUS", null, dec("0"))).toMatchObject({ mode: "PROVISIONAL", amount: dec("1200"), choice: "PREVIOUS" });
  });
  it("lets the encoder type a figure while the previous sheet is not approved", () => {
    expect(decideStarting(published, "MANUAL", null, dec("1000"))).toMatchObject({ mode: "MANUAL", amount: dec("1000"), choice: "MANUAL" });
  });
  it("keeps the typed figure after the previous sheet is approved", () => {
    expect(decideStarting(approved, "MANUAL", "MANUAL", dec("1000"))).toMatchObject({ mode: "MANUAL", amount: dec("1000") });
  });
  it("refuses a typed figure that was never allowed (previous sheet already approved)", () => {
    expect(decideStarting(approved, "MANUAL", null, dec("1000"))).toMatchObject({ mode: "CARRIED", amount: dec("900"), choice: null });
  });
  it("swaps a provisional figure for the approved one", () => {
    expect(decideStarting(approved, "PREVIOUS", "PREVIOUS", dec("1200"))).toMatchObject({ mode: "CARRIED", amount: dec("900") });
  });
});
