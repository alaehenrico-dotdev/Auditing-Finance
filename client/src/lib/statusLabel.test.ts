import { describe, expect, it } from "vitest";
import { statusLabel } from "./statusLabel";

describe("statusLabel", () => {
  it("shows PUBLISHED as SUBMITTED and leaves other statuses alone", () => {
    expect(statusLabel("PUBLISHED")).toBe("SUBMITTED");
    for (const s of ["DRAFT", "RETURNED", "APPROVED"]) expect(statusLabel(s)).toBe(s);
  });
});
