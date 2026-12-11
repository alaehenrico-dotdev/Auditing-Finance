import { describe, expect, it } from "vitest";
import { auditSummary } from "./auditSummary";

describe("auditSummary", () => {
  it("writes a liquidation in plain words", () => {
    const s = auditSummary("LIQUIDATE", { lineNo: 1, name: "MARIA ALLOWANCE", amount: "6000.00", liquidated: "100.00", returnedExcess: "0.00", note: "fare 100.00", balance: "5900.00" });
    expect(s).toEqual(["MARIA ALLOWANCE (line 1): spent ₱100.00 of ₱6,000.00", "Balance ₱5,900.00", "“fare 100.00”"]);
  });
  it("shows nothing for an entry without detail", () => expect(auditSummary("PASSWORD_CHANGE", null)).toEqual([]));
  it("falls back to readable key: value for unknown actions", () => expect(auditSummary("NEW_THING", { someKey: 3 })).toEqual(["Some key: 3"]));
});
