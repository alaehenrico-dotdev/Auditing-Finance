import { describe, expect, it } from "vitest";
import { computeReport } from "./reportMath.js";

describe("computeReport", () => {
  const input = {
    allowance: 500,
    incomes: [
      { paymentType: "CASH" as const, amount: 1000 },
      { paymentType: "CASH" as const, amount: "250.50" },
      { paymentType: "GCASH" as const, amount: 300 },
      { paymentType: "CREDIT" as const, amount: 200 },
    ],
    expenses: [{ amount: 100 }, { amount: 50 }],
  };

  it("only cash sales feed the remit", () => {
    const r = computeReport(input);
    expect(r.totalBenta.toString()).toBe("1750.5");
    expect(r.cashBenta.toString()).toBe("1250.5");
    expect(r.nonCashBenta.toString()).toBe("500");
    expect(r.totalGastos.toString()).toBe("150");
    expect(r.moneyRemit.toString()).toBe("1600.5");
  });

  it("avoids floating point drift", () => {
    const r = computeReport({ allowance: 0, incomes: [{ paymentType: "CASH", amount: 0.1 }, { paymentType: "CASH", amount: 0.2 }], expenses: [] });
    expect(r.totalBenta.toString()).toBe("0.3");
  });

  it("adds sukli (returned change) to the expected remit", () => {
    const r = computeReport({ ...input, returned: [{ amount: 50 }, { amount: "20.25" }] });
    expect(r.totalRemitted.toString()).toBe("70.25");
    expect(r.moneyRemit.toString()).toBe("1670.75");
    expect(computeReport(input).moneyRemit.toString()).toBe("1600.5");
  });

  it("counts cash in toward the remit but not toward Total Benta", () => {
    const base = computeReport(input);
    const r = computeReport({ ...input, cashIns: [{ amount: "1000.00" }, { amount: 250 }] });
    expect(r.cashIn.toString()).toBe("1250");
    expect(r.totalBenta.toString()).toBe(base.totalBenta.toString());
    expect(r.moneyRemit.minus(base.moneyRemit).toString()).toBe("1250");
  });

  it("is zero for an empty sheet", () => {
    expect(computeReport({ allowance: 0, incomes: [], expenses: [] }).moneyRemit.isZero()).toBe(true);
  });
});
