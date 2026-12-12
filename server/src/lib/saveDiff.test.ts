import { describe, expect, it } from "vitest";
import { diffSave } from "./saveDiff.js";

const base = { allowance: "0.00", expenses: [{ id: 1, name: "Ana", category: "GAS", receiptNo: null, amount: "100.00" }], incomes: [] };

describe("diffSave", () => {
  it("says nothing when a save changes nothing", () => {
    const d = diffSave(base, { allowance: "0", expenses: [{ id: 1, name: "Ana", category: "GAS", receiptNo: "", amount: "100" }], incomes: [] });
    expect(d).toEqual({ changes: [], moreChanges: 0 });
  });
  it("reports the old and new value of a changed amount, an added and a removed line", () => {
    const d = diffSave(base, { allowance: "0", expenses: [{ id: 1, name: "Ana", category: "GAS", receiptNo: "", amount: "150" }, { name: "Ben", category: "FOOD", receiptNo: "", amount: "40" }], incomes: [] });
    expect(d.changes).toEqual(['Expense "Ana": amount 100.00 -> 150', "Expense added: Ben 40"]);
    expect(diffSave(base, { allowance: "0", expenses: [], incomes: [] }).changes).toEqual(["Expense removed: Ana 100.00"]);
  });
  it("caps a very long list", () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ name: `L${i}`, category: "GAS", receiptNo: "", amount: "1" }));
    const d = diffSave({ ...base, expenses: [] }, { allowance: "0", expenses: many, incomes: [] });
    expect(d.changes).toHaveLength(40);
    expect(d.moreChanges).toBe(20);
  });
});
