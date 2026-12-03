import { describe, expect, it } from "vitest";
import { createBody, dropBlankLines, publishProblems, saveBody } from "./schemas.js";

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
    expect(publishProblems({ ...ready, incomes: [{ ...ready.incomes[0], name: "" }] }).join()).toMatch(/no name/);
    expect(publishProblems({ ...ready, otApproved: true }).join()).toMatch(/nobody is named/);
    expect(publishProblems({ ...ready, timeEnd: "" }).join()).toMatch(/Time start and time end/);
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
