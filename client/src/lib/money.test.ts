import { describe, expect, it } from "vitest";
import { computeSheet, formatPeso, toCents } from "./money";

describe("toCents", () => {
  it("parses plain, comma and decimal input", () => {
    expect(toCents("1,234.5")).toBe(123450);
    expect(toCents("₱ 20")).toBe(2000);
    expect(toCents("0.1") + toCents("0.2")).toBe(30);
  });
  it("treats blank and junk as 0", () => {
    expect(toCents("")).toBe(0);
    expect(toCents("abc")).toBe(0);
    expect(toCents(".")).toBe(0);
  });
  it("keeps the sign and truncates past centavos", () => {
    expect(toCents("-5.129")).toBe(-512);
  });
});

describe("computeSheet", () => {
  const base = {
    incomes: [
      { payment: "CASH" as const, amount: "1000" },
      { payment: "CASH" as const, amount: "250.50" },
      { payment: "GCASH" as const, amount: "300" },
      { payment: "CREDIT" as const, amount: "200" },
    ],
    expenses: [
      { category: "SUPPLIES" as const, amount: "100" },
      { category: "GAS" as const, amount: "50" },
    ],
    allowance: "500",
  };

  it("a cheque counts in the remit only when it was added to it", () => {
    const withCheque = (chequeInRemit: boolean) => computeSheet({ ...base, incomes: [...base.incomes, { payment: "CHEQUE" as const, amount: "4000", chequeInRemit }] });
    expect(withCheque(true).cashBenta).toBe(125050 + 400000);
    expect(withCheque(true).nonCashBenta).toBe(50000);
    expect(withCheque(false).cashBenta).toBe(125050);
    expect(withCheque(false).nonCashBenta).toBe(50000 + 400000);
  });

  it("only cash sales feed the remit; non-cash is tracked separately", () => {
    const t = computeSheet(base);
    expect(t.totalBenta).toBe(175050);
    expect(t.cashBenta).toBe(125050);
    expect(t.nonCashBenta).toBe(50000);
    expect(t.cashAvailable).toBe(175050);
    expect(t.totalGastos).toBe(15000);
    expect(t.moneyRemit).toBe(160050);
  });

  it("includes gas in total gastos and exposes it per category", () => {
    const t = computeSheet(base);
    expect(t.byCategory.GAS).toBe(5000);
    expect(t.byCategory.SUPPLIES).toBe(10000);
  });

});

describe("allowance category", () => {
  it("counts allowance paid out as an expense", () => {
    const t = computeSheet({ incomes: [{ payment: "CASH", amount: "1000" }], expenses: [{ category: "ALLOWANCE", amount: "150" }], allowance: "0" });
    expect(t.byCategory.ALLOWANCE).toBe(15000);
    expect(t.totalGastos).toBe(15000);
    expect(t.moneyRemit).toBe(85000);
  });
});

describe("sukli", () => {
  const args = { incomes: [{ payment: "CASH" as const, amount: "1000" }], expenses: [{ category: "FARE" as const, amount: "150" }], allowance: "0" };
  it("adds the returned change to the expected remit", () => {
    expect(computeSheet(args).moneyRemit).toBe(85000);
    const t = computeSheet({ ...args, returned: [{ amount: "50" }, { amount: "20.25" }] });
    expect(t.totalRemitted).toBe(7025);
    expect(t.moneyRemit).toBe(92025);
  });
});

describe("computeSheet withdrawals", () => {
  it("takes the withdrawn amount off the expected remit", () => {
    const args = { incomes: [{ payment: "CASH" as const, amount: "1000" }], expenses: [], allowance: "0" };
    expect(computeSheet(args).moneyRemit).toBe(100000);
    const t = computeSheet({ ...args, withdrawn: 25050 });
    expect(t.moneyRemit).toBe(74950);
    expect(t.withdrawn).toBe(25050);
    expect(t.totalBenta).toBe(100000);
  });
});

describe("formatPeso", () => {
  it("formats with two decimals", () => {
    expect(formatPeso(123450)).toBe("1,234.50");
    expect(formatPeso(-5)).toBe("-0.05");
  });
});
