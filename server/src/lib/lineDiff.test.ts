import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { LineError, planExpenseSave, type ExistingExpense } from "./lineDiff.js";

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
