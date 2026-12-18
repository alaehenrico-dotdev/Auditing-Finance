import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { isCashSource, overspendProblem, owedBalance, paidBack } from "./reimbursement.js";

const D = (v: string) => new Prisma.Decimal(v);
const pay = (amount: string, voided = false) => ({ amount: D(amount), voidedAt: voided ? new Date() : null });

describe("overspendProblem", () => {
  it("accepts a normal liquidation with no overspend", () => expect(overspendProblem("20.00", "0", "")).toBeNull());
  it("needs a reason for an overspend", () => {
    expect(overspendProblem("0", "500.00", "")).toMatch(/why more/);
    expect(overspendProblem("0", "500.00", "  ab ")).toMatch(/why more/);
    expect(overspendProblem("0", "500.00", "Fuel went up")).toBeNull();
  });
  it("refuses sukli and an overspend together", () => expect(overspendProblem("10.00", "500.00", "Fuel")).toMatch(/both/));
});

describe("owedBalance", () => {
  it("counts what is paid back", () => {
    expect(owedBalance("500.00", [pay("200.00")]).toFixed(2)).toBe("300.00");
    expect(paidBack([pay("200.00"), pay("100.00")]).toFixed(2)).toBe("300.00");
  });
  it("gives a cancelled payout back to the balance", () => expect(owedBalance("500.00", [pay("500.00", true)]).toFixed(2)).toBe("500.00"));
  it("never goes below zero", () => expect(owedBalance("500.00", [pay("600.00")]).toFixed(2)).toBe("0.00"));
  it("is the full amount when nothing is paid", () => expect(owedBalance("0.10", []).toFixed(2)).toBe("0.10"));
});

describe("isCashSource", () => {
  it("only the drawer takes cash off the sheet", () => {
    expect(isCashSource("DRAWER")).toBe(true);
    for (const s of ["BANK", "GCASH", "PAYROLL", "OTHER"]) expect(isCashSource(s)).toBe(false);
  });
});
