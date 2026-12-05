import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { LineError, planExpenseSave, planIncomeSave, type ExistingExpense } from "./lineDiff.js";

const stored = (id: number, status: "PENDING" | "DONE" = "PENDING"): ExistingExpense => ({
  id, name: `Item ${id}`, category: "OTHER" as const, receiptNo: null, amount: new Prisma.Decimal("100"), status,
});
const same = (id: number) => ({ id, name: `Item ${id}`, category: "OTHER" as const, receiptNo: "", amount: "100.00" });

describe("planExpenseSave", () => {
  it("updates lines by id, creates new ones, deletes the ones left out", () => {
    const plan = planExpenseSave([stored(1), stored(2), stored(3)], [same(3), { name: "New", category: "GAS" as const, receiptNo: "", amount: "5" }, same(1)]);
    expect(plan.updates.map((u) => [u.id, u.lineNo])).toEqual([[3, 1], [1, 3]]);
    expect(plan.creates).toHaveLength(1);
    expect(plan.creates[0].lineNo).toBe(2);
    expect(plan.deleteIds).toEqual([2]);
  });

  it("lets a Pending line be edited", () => {
    expect(() => planExpenseSave([stored(1)], [{ ...same(1), amount: "250" }])).not.toThrow();
  });

  it("refuses to change a Done line", () => {
    expect(() => planExpenseSave([stored(1, "DONE")], [{ ...same(1), amount: "250" }])).toThrow(LineError);
    expect(() => planExpenseSave([stored(1, "DONE")], [{ ...same(1), name: "Someone" }])).toThrow(/already marked Done/);
  });

  it("accepts a Done line that comes back unchanged, even with different decimal formatting", () => {
    expect(() => planExpenseSave([stored(1, "DONE")], [{ ...same(1), amount: "100" }])).not.toThrow();
  });

  it("refuses to remove a Done line", () => {
    expect(() => planExpenseSave([stored(1, "DONE"), stored(2)], [same(2)])).toThrow(/cannot be removed/);
  });

  it("rejects ids that are not on this sheet and duplicate ids", () => {
    expect(() => planExpenseSave([stored(1)], [same(99)])).toThrow(LineError);
    expect(() => planExpenseSave([stored(1)], [same(1), same(1)])).toThrow(/twice/);
  });
});

describe("planIncomeSave", () => {
  it("keeps lines by id (so they keep their receipts), creates new ones and lists the dropped ones", () => {
    const plan = planIncomeSave([10, 11, 12], [{ id: 12 }, {}, { id: 10 }]);
    expect(plan.updates.map((u) => [u.id, u.lineNo])).toEqual([[12, 1], [10, 3]]);
    expect(plan.creates.map((c) => c.lineNo)).toEqual([2]);
    expect(plan.deleteIds).toEqual([11]);
  });

  it("rejects an unknown id and a repeated id", () => {
    expect(() => planIncomeSave([10], [{ id: 99 }])).toThrow(LineError);
    expect(() => planIncomeSave([10], [{ id: 10 }, { id: 10 }])).toThrow(/twice/);
  });
});

describe("line dates", () => {
  const doneOn = (d: string) => ({ ...stored(1, "DONE"), lineDate: new Date(`${d}T00:00:00.000Z`) });
  it("lets a Pending line change its date", () => {
    expect(() => planExpenseSave([{ ...stored(1), lineDate: new Date("2026-12-04T00:00:00.000Z") }], [{ ...same(1), date: "2026-12-05" }])).not.toThrow();
  });
  it("freezes the date of a Done line", () => {
    expect(() => planExpenseSave([doneOn("2026-12-04")], [{ ...same(1), date: "2026-12-05" }])).toThrow(/already marked Done/);
    expect(() => planExpenseSave([doneOn("2026-12-04")], [{ ...same(1), date: "2026-12-04" }])).not.toThrow();
  });
});
