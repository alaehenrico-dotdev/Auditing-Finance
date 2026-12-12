import { describe, expect, it } from "vitest";
import { sheetsPdf } from "./exportPdf.js";
import type { ReportDto } from "./reportDto.js";

const sheet = {
  reportDate: "2026-12-12", status: "APPROVED", preparedBy: { id: 1, name: "Ana" }, approvedBy: { id: 2, name: "Ben" }, allowance: "1000.00",
  receivedCash: "1500.00", variance: "0.00",
  totals: { totalBenta: "500.00", cashBenta: "500.00", nonCashBenta: "0.00", totalGastos: "0.00", cashIn: "0.00", moneyRemit: "1500.00", totalRemitted: "0.00", totalWithdrawn: "0.00" },
  incomes: [{ name: "Cruz", area: "Naga", vehicle: "Van", paymentType: "CASH", slip: "PN-000001", ref: "", amount: "500.00" }],
  expenses: [], cashIns: [], withdrawals: [],
} as unknown as ReportDto;

describe("sheetsPdf", () => {
  it("makes a PDF with one page per sheet", async () => {
    const pdf = await sheetsPdf([sheet, sheet]);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.toString("latin1").match(/\/Type \/Page\b/g)).toHaveLength(2);
  });
});
