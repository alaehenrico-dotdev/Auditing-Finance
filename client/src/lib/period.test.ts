import { describe, expect, it } from "vitest";
import { monthOf, rangeProblem, weekOf } from "./period";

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

describe("rangeProblem", () => {
  it("accepts a single day and an ordinary range", () => {
    expect(rangeProblem({ from: "2026-12-01", to: "2026-12-01" })).toBe("");
    expect(rangeProblem({ from: "2026-12-01", to: "2026-12-14" })).toBe("");
  });
  it("needs both dates, in order", () => {
    expect(rangeProblem({ from: "", to: "2026-12-14" })).toMatch(/both/);
    expect(rangeProblem({ from: "2026-12-14", to: "2026-12-01" })).toMatch(/after/);
  });
  it("allows 366 days at most, like the server", () => {
    expect(rangeProblem({ from: "2026-01-01", to: "2026-12-31" })).toBe("");
    expect(rangeProblem({ from: "2025-12-01", to: "2026-12-31" })).toMatch(/at most/);
  });
});
