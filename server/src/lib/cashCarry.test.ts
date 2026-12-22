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
  const unapproved = { kind: "UNAPPROVED" as const, date: day("2026-12-15"), amount: dec("1200") };

  it("takes the typed figure on the first sheet", () => {
    expect(decideStarting(null, null, dec("500"))).toMatchObject({ mode: "OPEN", amount: dec("500") });
  });
  it("starts clean: nothing is carried until the encoder chooses, even after an approved day", () => {
    expect(decideStarting(approved, null, dec("5"))).toMatchObject({ mode: "CHOOSE", amount: dec("0"), choice: null });
    expect(decideStarting(unapproved, null, dec("5"))).toMatchObject({ mode: "CHOOSE", amount: dec("0") });
  });
  it("uses the approved sheet's received cash when chosen", () => {
    expect(decideStarting(approved, "PREVIOUS", dec("0"))).toMatchObject({ mode: "CARRIED", amount: dec("900"), choice: "PREVIOUS" });
  });
  it("uses an unapproved sheet's Money Remit, provisionally, when chosen", () => {
    expect(decideStarting(unapproved, "PREVIOUS", dec("0"))).toMatchObject({ mode: "PROVISIONAL", amount: dec("1200"), choice: "PREVIOUS" });
  });
  it("does not start a day below zero: the choice stays open when the previous remit is negative", () => {
    const short = { ...unapproved, amount: dec("-2500") };
    expect(decideStarting(short, "PREVIOUS", dec("0"))).toMatchObject({ mode: "CHOOSE", amount: dec("0"), choice: null });
    expect(decideStarting(short, "MANUAL", dec("5"))).toMatchObject({ mode: "MANUAL", amount: dec("5") });
  });
  it("takes a typed figure when chosen, whether or not the previous sheet is approved", () => {
    expect(decideStarting(approved, "MANUAL", dec("1000"))).toMatchObject({ mode: "MANUAL", amount: dec("1000"), choice: "MANUAL" });
    expect(decideStarting(unapproved, "MANUAL", dec("1000"))).toMatchObject({ mode: "MANUAL", amount: dec("1000") });
  });
});
