import { describe, expect, it } from "vitest";
import { canApprove, canEdit, canReopen, canReturn, canWithdraw } from "./workflow.js";

describe("workflow", () => {
  it("lets the encoder edit only drafts and returned sheets", () => {
    expect(canEdit("DRAFT").ok).toBe(true);
    expect(canEdit("RETURNED").ok).toBe(true);
    expect(canEdit("PUBLISHED").ok).toBe(false);
    expect(canEdit("APPROVED").ok).toBe(false);
  });

  it("approves only published sheets", () => {
    expect(canApprove("PUBLISHED", 2, 1).ok).toBe(true);
    for (const s of ["DRAFT", "RETURNED", "APPROVED"] as const) expect(canApprove(s, 2, 1).ok).toBe(false);
  });

  it("never lets someone approve their own sheet", () => {
    const r = canApprove("PUBLISHED", 1, 1);
    expect(r.ok).toBe(false);
  });

  it("returns only published sheets and reopens only approved ones", () => {
    expect(canReturn("PUBLISHED").ok).toBe(true);
    expect(canReturn("APPROVED").ok).toBe(false);
    expect(canReopen("APPROVED").ok).toBe(true);
    expect(canReopen("PUBLISHED").ok).toBe(false);
  });

  it("allows withdrawals on every sheet except an approved one that cannot be adjusted", () => {
    expect(canWithdraw("DRAFT").ok).toBe(true);
    expect(canWithdraw("RETURNED").ok).toBe(true);
    expect(canWithdraw("PUBLISHED").ok).toBe(true);
    expect(canWithdraw("APPROVED").ok).toBe(true);
    expect(canWithdraw("APPROVED", "A later day was approved.").ok).toBe(false);
  });
});
