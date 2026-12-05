import { describe, expect, it } from "vitest";
import { liquidationOf, parseItems } from "./liquidation";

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
});
