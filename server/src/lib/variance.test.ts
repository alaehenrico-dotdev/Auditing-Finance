import { describe, expect, it } from "vitest";
import { varianceNote } from "./variance.js";

describe("varianceNote", () => {
  it("says so when received matches expected", () => {
    expect(varianceNote("1000.00", "1000.00", "500.00")).toBe("Received matches expected.");
  });
  it("names the shortage and the Pending expenses on the sheet", () => {
    expect(varianceNote("1000.00", "700.00", "300.00")).toBe("Short by ₱ 300.00. ₱ 300.00 of expenses are still Pending (not yet remitted).");
  });
  it("names an overage without a Pending line when nothing is pending", () => {
    expect(varianceNote("1000.00", "1050.50", "0")).toBe("Over by ₱ 50.50.");
  });
});
