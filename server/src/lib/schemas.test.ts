import { describe, expect, it } from "vitest";
import { createBody, dropBlankLines, publishProblems, saveBody , cashInBody, periodPdfBody, periodRange, withdrawBody } from "./schemas.js";

const base = {
  otApproved: false,
  expenses: [{ name: "Juan", category: "SUPPLIES", amount: "1,200.50" }],
  incomes: [{ name: "Maria", paymentType: "CASH", amount: "5000" }],
};

describe("saveBody", () => {
  it("normalizes comma amounts and fills defaults", () => {
    const b = saveBody.parse(base);
    expect(b.expenses[0].amount).toBe("1200.50");
    expect(b.allowance).toBe("0");
    expect(b.timeStart).toBe("");
  });

  it("rejects negative, non-numeric and over-precise amounts", () => {
    for (const bad of ["-5", "abc", "1.234", "1e3"]) {
      expect(saveBody.safeParse({ ...base, expenses: [{ ...base.expenses[0], amount: bad }] }).success).toBe(false);
    }
  });

  it("rejects unknown payment types", () => {
    expect(saveBody.safeParse({ ...base, incomes: [{ name: "x", paymentType: "CHECK", amount: "1" }] }).success).toBe(false);
  });
});

describe("dropBlankLines", () => {
  it("removes rows with no name and no amount, keeps the rest", () => {
    const b = saveBody.parse({
      ...base,
      expenses: [...base.expenses, { name: "", category: "OTHER", amount: "" }],
    });
    expect(dropBlankLines(b).expenses).toHaveLength(1);
  });

  it("keeps a row that has an amount but no name so publish can flag it", () => {
    const b = saveBody.parse({ ...base, incomes: [{ name: "", paymentType: "CASH", amount: "50" }] });
    expect(dropBlankLines(b).incomes).toHaveLength(1);
  });
});

describe("publishProblems", () => {
  const ready = dropBlankLines(saveBody.parse({ ...base, timeStart: "08:00", timeEnd: "17:00" }));

  it("passes a complete sheet", () => {
    expect(publishProblems(ready)).toEqual([]);
  });

  it("flags empty sheet, missing name, OT without a name and missing times", () => {
    expect(publishProblems(dropBlankLines(saveBody.parse({ expenses: [], incomes: [] })))).toContain("The sheet is empty.");
    expect(publishProblems({ ...ready, incomes: [{ ...ready.incomes[0], name: "" }] })).toEqual([]);
  });

});

describe("createBody date", () => {
  it("accepts a real day, including a leap day", () => {
    expect(createBody.safeParse({ date: "2026-12-03" }).success).toBe(true);
    expect(createBody.safeParse({ date: "2028-02-29" }).success).toBe(true);
  });
  it("rejects days that do not exist instead of rolling them into the next month", () => {
    for (const date of ["2026-02-31", "2027-02-29", "2026-04-31", "2026-13-01", "2026-00-10", "2026-06-00"]) {
      expect(createBody.safeParse({ date }).success, date).toBe(false);
    }
  });
});

describe("line dates", () => {
  const base = { branch: "", timeStart: "", timeEnd: "", otApproved: false, otApprovedBy: "", allowance: "0", remarks: "", incomes: [] };
  const line = (date?: string) => ({ ...base, expenses: [{ name: "A", category: "GAS", receiptNo: "", amount: "1", date }] });
  it("accepts a real date and a missing one", () => {
    expect(saveBody.safeParse(line("2026-12-05")).success).toBe(true);
    expect(saveBody.safeParse(line()).success).toBe(true);
  });
  it("rejects a date that does not exist or is badly formed", () => {
    expect(saveBody.safeParse(line("2026-02-31")).success).toBe(false);
    expect(saveBody.safeParse(line("12/05/2026")).success).toBe(false);
  });
});

describe("estimated sales", () => {
  const sale = (over: object) => dropBlankLines(saveBody.parse({ ...base, incomes: [{ name: "Route 1", paymentType: "CASH", amount: "4800", estimated: "5000", ...over }] }));
  it("needs a reason when the money differs from the estimate", () => {
    expect(publishProblems(sale({}))[0]).toMatch(/short/);
    expect(publishProblems(sale({ amount: "5200" }))[0]).toMatch(/over/);
  });
  it("is fine with a reason or when it matches", () => {
    expect(publishProblems(sale({ gapNote: "Two stops cancelled" }))).toEqual([]);
    expect(publishProblems(sale({ amount: "5000" }))).toEqual([]);
  });
  it("does not ask why while the sale is still waiting for its money", () => {
    const waiting = sale({ id: 9, amount: "0" });
    expect(publishProblems(waiting, [9])).toEqual([]);
    expect(publishProblems(waiting)[0]).toMatch(/short/);
  });
  it("treats a sale without an estimate as before", () => {
    expect(saveBody.parse(base).incomes[0].estimated).toBe("");
  });
});

describe("admin cash in", () => {
  it("needs a source and a positive amount", () => {
    expect(cashInBody.safeParse({ name: "Admin float", amount: "500", passcode: "1234" }).success).toBe(true);
    expect(cashInBody.safeParse({ name: "", amount: "500", passcode: "1234" }).success).toBe(false);
    expect(cashInBody.safeParse({ name: "Admin float", amount: "0", passcode: "1234" }).success).toBe(false);
    expect(cashInBody.safeParse({ name: "Admin float", amount: "500" }).success).toBe(false); // no passcode
  });
});

describe("period range", () => {
  it("accepts a week and a month", () => {
    expect(periodRange.safeParse({ from: "2026-12-07", to: "2026-12-13" }).success).toBe(true);
    expect(periodRange.safeParse({ from: "2026-12-01", to: "2026-12-31" }).success).toBe(true);
  });
  it("refuses a backwards, impossible or over-long range", () => {
    expect(periodRange.safeParse({ from: "2026-12-13", to: "2026-12-07" }).success).toBe(false);
    expect(periodRange.safeParse({ from: "2026-02-30", to: "2026-03-01" }).success).toBe(false);
    expect(periodRange.safeParse({ from: "2025-01-01", to: "2026-12-31" }).success).toBe(false);
  });
  it("needs a Prepared by name for the PDF", () => {
    expect(periodPdfBody.safeParse({ from: "2026-12-07", to: "2026-12-13", preparedBy: "Ana" }).success).toBe(true);
    expect(periodPdfBody.safeParse({ from: "2026-12-07", to: "2026-12-13", preparedBy: "  " }).success).toBe(false);
  });
});

describe("withdrawBody source", () => {
  const base = { amount: "100.00", reason: "Reimbursement: Ana", passcode: "x" };
  it("is the drawer unless said otherwise", () => expect(withdrawBody.parse(base).source).toBe("DRAWER"));
  it("accepts another source only for an expense it pays back", () => {
    expect(withdrawBody.safeParse({ ...base, source: "BANK" }).success).toBe(false);
    expect(withdrawBody.safeParse({ ...base, source: "BANK", expenseLineId: 5 }).success).toBe(true);
    expect(withdrawBody.safeParse({ ...base, source: "CHEQUE", expenseLineId: 5 }).success).toBe(false);
  });
});
