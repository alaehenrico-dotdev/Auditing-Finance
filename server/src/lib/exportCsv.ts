import type { ReportDto } from "./reportDto.js";

export const EXPORT_KINDS = ["summary", "lines", "pdf"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

type Cell = string | number;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

/** Quotes a cell. Text a spreadsheet would run as a formula (=, +, -, @) gets a leading apostrophe; real numbers are left alone. */
export function csvCell(value: Cell): string {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text) && !PLAIN_NUMBER.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CRLF lines and a BOM so Excel reads the peso names and accents as UTF-8. */
export const toCsv = (rows: Cell[][]): string => `﻿${rows.map((r) => r.map(csvCell).join(",")).join("\r\n")}\r\n`;

const SUMMARY_HEAD = ["Date", "Status", "Prepared by", "Approved by", "Starting cash", "Total benta", "Cash benta", "Non-cash benta", "Total gastos", "Cash in", "Returned (sukli)", "Withdrawn", "Expected Money Remit", "Received cash", "Variance"];
const LINES_HEAD = ["Date", "Sheet status", "Section", "Name", "Detail", "Amount", "Status", "Returned"];

const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(" · ");

export function summaryRows(sheets: ReportDto[]): Cell[][] {
  return [SUMMARY_HEAD, ...sheets.map((r) => [
    r.reportDate, r.status, r.preparedBy.name, r.approvedBy?.name ?? "", r.allowance,
    r.totals.totalBenta, r.totals.cashBenta, r.totals.nonCashBenta, r.totals.totalGastos, r.totals.cashIn,
    r.totals.totalRemitted, r.totals.totalWithdrawn, r.totals.moneyRemit, r.receivedCash ?? "", r.variance ?? "",
  ])];
}

export function lineRows(sheets: ReportDto[]): Cell[][] {
  const rows: Cell[][] = [LINES_HEAD];
  for (const r of sheets) {
    const head = (section: string) => [r.reportDate, r.status, section];
    for (const e of r.expenses) rows.push([...head("Expense"), e.name, join(e.category, e.slip?.number, e.receiptNo && `receipt ${e.receiptNo}`), e.amount, e.status === "DONE" ? "Done" : "Pending", e.returnedAmount]);
    for (const i of r.incomes) rows.push([...head("Sale"), i.name, join(i.area, i.vehicle, i.paymentType, i.ref), i.amount, "", ""]);
    for (const c of r.cashIns) rows.push([...head("Deposit"), c.name, c.note, c.amount, "", ""]);
    for (const w of r.withdrawals) rows.push([...head("Withdrawal"), w.reason, `by ${w.by.name}`, w.amount, w.voidedAt ? "Voided" : "Active", ""]);
  }
  return rows;
}

export const buildRows = (kind: "summary" | "lines", sheets: ReportDto[]) => (kind === "summary" ? summaryRows(sheets) : lineRows(sheets));

const NAMES = { summary: "sheets", lines: "lines", pdf: "sheets" } as const;
export const exportFileName = (kind: ExportKind, from: string, to: string) => `finance-${NAMES[kind]}-${from}${from === to ? "" : `_to_${to}`}.${kind === "pdf" ? "pdf" : "csv"}`;
