import { describe, expect, it } from "vitest";
import { monthOf, weekOf } from "./period";

describe("weekOf", () => {
  it("runs Monday to Sunday", () => {
    expect(weekOf("2026-12-12")).toEqual({ from: "2026-12-07", to: "2026-12-13" }); // a Saturday
    expect(weekOf("2026-12-07")).toEqual({ from: "2026-12-07", to: "2026-12-13" }); // the Monday
    expect(weekOf("2026-12-13")).toEqual({ from: "2026-12-07", to: "2026-12-13" }); // the Sunday
  });
  it("crosses a month and a year", () => {
    expect(weekOf("2026-12-31")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
  });
});

describe("monthOf", () => {
  it("gives the first and last day", () => {
    expect(monthOf(2026, 12)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(monthOf(2026, 2)).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });
  it("knows leap years", () => {
    expect(monthOf(2028, 2).to).toBe("2028-02-29");
  });
});
