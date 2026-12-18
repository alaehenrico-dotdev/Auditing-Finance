import { describe, expect, it } from "vitest";
import { manilaToday, missingDays, parseWeekdays } from "./missingDays.js";

const base = { from: "2026-12-01", to: "2026-12-31", have: new Set<string>(), today: "2026-12-10", closedWeekdays: new Set<number>(), firstDay: "2026-12-01" };

describe("missingDays", () => {
  it("lists days without a sheet up to yesterday, not today", () => {
    const got = missingDays({ ...base, have: new Set(["2026-12-02", "2026-12-04"]) });
    expect(got).toEqual(["2026-12-01", "2026-12-03", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09"]);
  });

  it("skips closed weekdays", () => {
    // 2026-12-06 is a Sunday
    expect(missingDays({ ...base, closedWeekdays: new Set([0]) })).not.toContain("2026-12-06");
  });

  it("ignores days before the first sheet and returns nothing when there is none", () => {
    expect(missingDays({ ...base, firstDay: "2026-12-08" })).toEqual(["2026-12-08", "2026-12-09"]);
    expect(missingDays({ ...base, firstDay: null })).toEqual([]);
  });

  it("respects the range", () => {
    expect(missingDays({ ...base, from: "2026-12-08", to: "2026-12-30" })).toEqual(["2026-12-08", "2026-12-09"]);
  });
});

describe("helpers", () => {
  it("reads the date in Manila time", () => {
    expect(manilaToday(new Date("2026-12-17T17:00:00Z"))).toBe("2026-12-18");
    expect(manilaToday(new Date("2026-12-17T15:59:00Z"))).toBe("2026-12-17");
  });
  it("parses weekday lists", () => {
    expect([...parseWeekdays("0, 6,x,9")].sort()).toEqual([0, 6]);
    expect(parseWeekdays(undefined).size).toBe(0);
  });
});
