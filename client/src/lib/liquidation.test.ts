import { describe, expect, it } from "vitest";
import { accountedFor, liquidationOf, parseItems } from "./liquidation";

describe("liquidation summary", () => {
  it("splits the note the Mark done dialog writes into items", () => {
    expect(parseItems("Fare 50.00 · Food 120.50")).toEqual({ items: [{ label: "Fare", cents: 5000 }, { label: "Food", cents: 12050 }], text: "" });
    expect(parseItems("Bus fare to Cebu 1,000.00").text).toBe("Bus fare to Cebu 1,000.00");
  });
  it("keeps an older free-text note as it is", () => {
    expect(parseItems("returned the rest")).toEqual({ items: [], text: "returned the rest" });
  });
  it("spent is what was given minus the sukli", () => {
    const q = liquidationOf({ amount: "500.00", returnedAmount: "100.00", returnNote: "Fare 400.00" });
    expect(q).toMatchObject({ given: 50000, sukli: 10000, spent: 40000, text: "" });
    expect(q.items).toEqual([{ label: "Fare", cents: 40000 }]);
  });
  it("an overspend counts as spent and as owed to the person", () => {
    const q = liquidationOf({ amount: "1000.00", returnedAmount: "0.00", returnNote: "Fuel 1500.00", owed: "500.00" });
    expect(q).toMatchObject({ given: 100000, sukli: 0, owed: 50000, spent: 150000 });
  });
  it("a Pending expense shows what was saved so far, not a final sukli", () => {
    const q = accountedFor({ amount: "870.00", status: "PENDING", returnedAmount: "0.00", returnedExcess: "200.00", liquidatedAmount: "500.00", returnNote: "Fare 300.00 · Waiting fee 200.00" });
    expect(q).toMatchObject({ given: 87000, spent: 50000, sukli: 20000 });
    expect(q.items).toHaveLength(2);
  });
});
