import { afterEach, describe, expect, it, vi } from "vitest";
import { isPcCopyDue, lastMonthEnd } from "./pcCopy";

const withLast = (iso: string | null) => vi.stubGlobal("localStorage", { getItem: () => iso });
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h);

describe("month-end copy", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("the latest month-end is the last day of this month once it begins, else of the previous month", () => {
    expect(lastMonthEnd(at(2026, 12, 31, 0))).toEqual(at(2026, 12, 31, 0));
    expect(lastMonthEnd(at(2026, 12, 10))).toEqual(at(2026, 11, 30, 0));
    expect(lastMonthEnd(at(2028, 3, 5))).toEqual(at(2028, 2, 29, 0));
  });

  it("is due when no copy was ever saved", () => {
    withLast(null);
    expect(isPcCopyDue(at(2026, 12, 10).getTime())).toBe(true);
  });

  it("is due mid-month if the last copy predates the previous month-end", () => {
    withLast(at(2026, 11, 20).toISOString());
    expect(isPcCopyDue(at(2026, 12, 10).getTime())).toBe(true);
  });

  it("is not due once a copy was saved on or after the month-end day", () => {
    withLast(at(2026, 11, 30, 18).toISOString());
    expect(isPcCopyDue(at(2026, 12, 10).getTime())).toBe(false);
  });

  it("becomes due again when the next month-end day arrives", () => {
    withLast(at(2026, 11, 30, 18).toISOString());
    expect(isPcCopyDue(at(2026, 12, 31, 9).getTime())).toBe(true);
  });
});
