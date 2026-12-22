import { describe, expect, it } from "vitest";
import { searchWords, slipDigits } from "./cardSearch";

describe("card search", () => {
  it("splits on spaces, not on the letter s", () => {
    expect(searchWords("  Jose  Santos ")).toEqual(["jose", "santos"]);
    expect(searchWords(" ")).toEqual([]);
  });
  it("finds a slip by its bare number", () => {
    expect(slipDigits("SL-000042")).toBe("42");
    expect(slipDigits("")).toBe("");
  });
});
