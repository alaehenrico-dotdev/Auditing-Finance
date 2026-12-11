import { describe, expect, it } from "vitest";
import { csvCell, exportFileName, lineRows, summaryRows, toCsv } from "./exportCsv.js";
import type { ReportDto } from "./reportDto.js";

const sheet = {
  reportDate: "2026-12-01", status: "APPROVED", preparedBy: { id: 1, name: "Ana" }, approvedBy: { id: 2, name: "Boss" }, allowance: "1000.00",
  receivedCash: "950.00", variance: "-50.00",
  totals: { totalBenta: "500.00", cashBenta: "400.00", nonCashBenta: "100.00", totalGastos: "200.00", cashIn: "0.00", moneyRemit: "1000.00", totalRemitted: "0.00", totalWithdrawn: "0.00" },
  expenses: [{ name: "Juan, Jr.", category: "GAS", slip: { number: "SL-000007" }, receiptNo: "A1", amount: "200.00", status: "DONE", returnedAmount: "0.00" }],
  incomes: [{ name: "=cmd()", area: "North", vehicle: "V1", paymentType: "CASH", ref: "", amount: "500.00" }],
  cashIns: [],
  withdrawals: [{ reason: "Bank", by: { name: "Ana" }, amount: "100.00", voidedAt: "2026-12-01T00:00:00Z" }],
} as unknown as ReportDto;

describe("csvCell", () => {
  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("x\ny")).toBe('"x\ny"');
  });
  it("defuses spreadsheet formulas but keeps negative numbers", () => {
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell("@evil")).toBe("'@evil");
    expect(csvCell("-50.00")).toBe("-50.00");
    expect(csvCell("-cmd")).toBe("'-cmd");
  });
});

describe("rows", () => {
  it("summary has one row per sheet under a header", () => {
    const rows = summaryRows([sheet]);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toContain("-50.00");
    expect(rows[1]!.length).toBe(rows[0]!.length);
  });
  it("lines lists every section with the same column count", () => {
    const rows = lineRows([sheet]);
    expect(rows.map((r) => r[2])).toEqual(["Section", "Expense", "Sale", "Withdrawal"]);
    expect(rows.every((r) => r.length === rows[0]!.length)).toBe(true);
    expect(rows[3]![6]).toBe("Voided");
    expect(rows[1]![4]).toBe("GAS · SL-000007 · receipt A1");
  });
  it("starts with a BOM and ends each line with CRLF", () => {
    const csv = toCsv([["a", "b"]]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv.endsWith("a,b\r\n")).toBe(true);
  });
  it("names the file after what and when", () => {
    expect(exportFileName("lines", "2026-12-01", "2026-12-31")).toBe("finance-lines-2026-12-01_to_2026-12-31.csv");
  });
});
