import { describe, expect, it } from "vitest";
import { computeReport, expectedRemit } from "./reportMath.js";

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

  it("a cheque sale is recorded but not remitted in cash", () => {
    const r = computeReport({ allowance: 0, incomes: [{ paymentType: "CASH" as const, amount: 1000 }, { paymentType: "CHEQUE" as const, amount: 4000 }], expenses: [] });
    expect(r.totalBenta.toString()).toBe("5000");
    expect(r.cashBenta.toString()).toBe("1000");
    expect(r.nonCashBenta.toString()).toBe("4000");
    expect(r.moneyRemit.toString()).toBe("1000");
  });

  it("a cheque added to the expected remit counts like cash; one left out does not", () => {
    const base = { allowance: 0, expenses: [] };
    const yes = computeReport({ ...base, incomes: [{ paymentType: "CASH" as const, amount: 1000 }, { paymentType: "CHEQUE" as const, amount: 4000, chequeInRemit: true }] });
    expect(yes.cashBenta.toString()).toBe("5000");
    expect(yes.nonCashBenta.toString()).toBe("0");
    expect(yes.moneyRemit.toString()).toBe("5000");
    const no = computeReport({ ...base, incomes: [{ paymentType: "CASH" as const, amount: 1000 }, { paymentType: "CHEQUE" as const, amount: 4000, chequeInRemit: false }] });
    expect(no.moneyRemit.toString()).toBe("1000");
    // the flag means nothing on another payment type
    const other = computeReport({ ...base, incomes: [{ paymentType: "GCASH" as const, amount: 700, chequeInRemit: true }] });
    expect(other.cashBenta.toString()).toBe("0");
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

  it("takes withdrawals out of the expected remit and reports the total", () => {
    const base = computeReport(input);
    const r = computeReport({ ...input, withdrawals: [{ amount: "300.25" }, { amount: 100 }] });
    expect(r.totalWithdrawn.toString()).toBe("400.25");
    expect(base.moneyRemit.minus(r.moneyRemit).toString()).toBe("400.25");
    expect(r.totalBenta.toString()).toBe(base.totalBenta.toString());
  });

  it("expectedRemit is the same formula computeReport uses", () => {
    const t = computeReport({ ...input, cashIns: [{ amount: 50 }], withdrawals: [{ amount: 20 }] });
    const e = expectedRemit({ allowance: input.allowance, cashBenta: t.cashBenta, cashIn: t.cashIn, totalGastos: t.totalGastos, totalRemitted: t.totalRemitted, totalWithdrawn: t.totalWithdrawn });
    expect(e.toString()).toBe(t.moneyRemit.toString());
  });
});
