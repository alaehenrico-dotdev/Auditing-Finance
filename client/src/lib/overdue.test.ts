import { describe, expect, it } from "vitest";
import { dueState, overdueBefore } from "./overdue";

const now = new Date(2026, 11, 10); // Dec 10, 2026

describe("liquidation deadline (5 days)", () => {
  it("counts down from the day the money was released", () => {
    expect(dueState("2026-12-10", now)).toMatchObject({ kind: "ok", text: "5 days left" });
    expect(dueState("2026-12-07", now)).toMatchObject({ kind: "ok", text: "2 days left" });
    expect(dueState("2026-12-06", now)).toMatchObject({ kind: "soon", text: "Due tomorrow" });
    expect(dueState("2026-12-05", now)).toMatchObject({ kind: "due", text: "Due today" });
  });
  it("is overdue after the deadline", () => {
    expect(dueState("2026-12-04", now)).toMatchObject({ kind: "late", text: "Overdue 1 day" });
    expect(dueState("2026-12-01", now)).toMatchObject({ kind: "late", text: "Overdue 4 days" });
  });
  it("treats a future date as not started", () => {
    expect(dueState("2026-12-20", now).kind).toBe("ok");
  });
  it("overdueBefore is today minus the deadline", () => {
    expect(overdueBefore(now)).toBe("2026-12-05");
  });
});
