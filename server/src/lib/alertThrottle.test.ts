import { describe, expect, it } from "vitest";
import { shouldAlert } from "./alertThrottle.js";

describe("shouldAlert", () => {
  it("lets the first one through and holds repeats until the gap passes", () => {
    expect(shouldAlert("t1", 1000, 0)).toBe(true);
    expect(shouldAlert("t1", 1000, 999)).toBe(false);
    expect(shouldAlert("t1", 1000, 1000)).toBe(true);
  });
  it("keeps keys apart", () => {
    expect(shouldAlert("t2a", 1000, 0)).toBe(true);
    expect(shouldAlert("t2b", 1000, 0)).toBe(true);
  });
});
