import { describe, expect, it } from "vitest";
import { flowExceptions, type ExceptionEvent } from "./flowExceptions.js";

const sheets = [{ id: 1, date: "2026-12-08", approvedById: 7 }];
const ev = (action: string, detail: Record<string, unknown> = {}, userId = 7): ExceptionEvent => ({ action, sheetId: 1, userId, userName: "Ben", at: new Date("2026-12-09T01:00:00Z"), detail });

describe("flowExceptions", () => {
  it("flags returns, reopens, voided and post-approval movements", () => {
    const t = flowExceptions(sheets, [ev("RETURN", { reason: "wrong total" }), ev("REOPEN"), ev("WITHDRAW_VOID", { amount: "50.00", reason: "typo" }), ev("WITHDRAW", { amount: "10.00", afterApproval: true }), ev("CASH_IN", { amount: "5.00", afterApproval: true })].map((x) => x)).map((x) => x.text);
    expect(t).toEqual(["Returned by Ben: wrong total", "Reopened by Ben", "Withdrawal of PHP 50.00 voided by Ben: typo", "Withdrawal of PHP 10.00 by Ben after approval", "Deposit of PHP 5.00 by Ben after approval"]);
  });
  it("flags a deposit by the admin who approved the sheet, but not by another admin", () => {
    expect(flowExceptions(sheets, [ev("CASH_IN", { amount: "5.00" }, 7)])).toHaveLength(1);
    expect(flowExceptions(sheets, [ev("CASH_IN", { amount: "5.00" }, 8)])).toHaveLength(0);
  });
  it("flags a typed starting cash, not a carried or provisional one", () => {
    const t = flowExceptions(sheets, [ev("OPENING", { choice: "MANUAL", from: "0.00", to: "1000.00", previous: "1200.00", reason: "admin took 200" }), ev("OPENING", { choice: "PREVIOUS", to: "1200.00" }), ev("OPENING", { from: "0.00", to: "900.00" })]).map((x) => x.text);
    expect(t).toEqual(["Starting cash typed by Ben: PHP 1000.00 instead of the previous sheet's PHP 1200.00: admin took 200"]);
  });
  it("ignores ordinary withdrawals and sheets outside the list", () => {
    expect(flowExceptions(sheets, [ev("WITHDRAW", { amount: "1.00" }), { ...ev("RETURN"), sheetId: 99 }])).toEqual([]);
  });
});
