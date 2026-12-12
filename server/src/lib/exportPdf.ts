import PDFDocument from "pdfkit";
import type { ReportDto } from "./reportDto.js";

type Row = string[];
const MARGIN = 30;
const ROW_H = 15;

const day = (iso: string) => new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });

function table(doc: PDFKit.PDFDocument, title: string, heads: string[], widths: number[], rows: Row[]) {
  if (!rows.length) return;
  const row = (cells: string[], bold: boolean) => {
    if (doc.y + ROW_H > doc.page.height - MARGIN) doc.addPage();
    const y = doc.y;
    let x = MARGIN;
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(8);
    cells.forEach((c, i) => {
      doc.text(c, x + 2, y + 3, { width: widths[i]! - 4, height: ROW_H - 4, ellipsis: true, align: i === cells.length - 1 && heads[i]!.includes("PHP") ? "right" : "left", lineBreak: false });
      x += widths[i]!;
    });
    doc.moveTo(MARGIN, y + ROW_H).lineTo(x, y + ROW_H).lineWidth(0.3).stroke("#888");
    doc.y = y + ROW_H;
  };
  doc.moveDown(0.6).font("Helvetica-Bold").fontSize(9.5).text(title, MARGIN);
  doc.moveDown(0.2);
  row(heads, true);
  rows.forEach((r) => row(r, false));
}

function sheetPage(doc: PDFKit.PDFDocument, r: ReportDto, preparedBy?: string) {
  const w = doc.page.width - MARGIN * 2;
  doc.font("Helvetica-Bold").fontSize(14).text(`Ala Eh Product Ventures - Sheet ${r.reportDate}`, MARGIN, MARGIN);
  doc.font("Helvetica").fontSize(9)
    .text(`${r.status} | Prepared by ${preparedBy ?? r.preparedBy.name}${r.approvedBy ? ` | Approved by ${r.approvedBy.name}` : ""}`, MARGIN);
  const t = r.totals;
  const sums: Row[] = [
    ["Starting cash", r.allowance], ["Total benta", t.totalBenta], ["Cash benta", t.cashBenta], ["Non-cash benta", t.nonCashBenta],
    ["Total gastos", t.totalGastos], ["Deposits", t.cashIn], ["Returned (sukli)", t.totalRemitted], ["Withdrawn", t.totalWithdrawn],
    ["Expected Money Remit", t.moneyRemit], ["Received cash", r.receivedCash ?? "-"], ["Variance", r.variance ?? "-"],
  ];
  table(doc, "Summary", ["Item", "Amount (PHP)"], [w * 0.6, w * 0.4], sums);
  const g = [w * 0.05, w * 0.22, w * 0.15, w * 0.15, w * 0.17, w * 0.1, w * 0.16];
  table(doc, "Pumasok na Pera (sales)", ["#", "Name", "Area", "Vehicle", "Payment / Slip", "Ref", "Amount (PHP)"], g,
    r.incomes.map((i, n) => [String(n + 1), i.name, i.area, i.vehicle, [i.paymentType, i.slip].filter(Boolean).join(" "), i.ref, i.amount]));
  table(doc, "Nagastos (expenses)", ["#", "Name", "Category", "Slip", "Status", "Returned", "Amount (PHP)"], g,
    r.expenses.map((e, n) => [String(n + 1), e.name, e.category, e.slip?.number ?? e.receiptNo, e.status === "DONE" ? "Done" : "Pending", e.returnedAmount, e.amount]));
  table(doc, "Deposits", ["Source", "Added by", "When", "Amount (PHP)"], [w * 0.35, w * 0.2, w * 0.25, w * 0.2],
    r.cashIns.map((c) => [c.name, c.by ?? "", c.at ? day(c.at) : "", c.amount]));
  table(doc, "Withdrawals", ["Reason", "By", "State", "Amount (PHP)"], [w * 0.45, w * 0.2, w * 0.15, w * 0.2],
    r.withdrawals.map((x) => [x.reason, x.by.name, x.voidedAt ? "Voided" : "Active", x.amount]));
  denominations(doc);
}

/** Hand count of the cash handed over: a blank table to fill in on paper. */
function denominations(doc: PDFKit.PDFDocument) {
  const w = 230;
  const x = doc.page.width - MARGIN - w;
  const rowH = 17;
  if (doc.y + rowH * 11 + 14 > doc.page.height - MARGIN) doc.addPage();
  doc.moveDown(0.8).font("Helvetica-Bold").fontSize(9.5);
  let y = doc.y;
  const cell = (text: string, cx: number, cw: number, align: "left" | "right" | "center") => {
    doc.rect(cx, y, cw, rowH).lineWidth(0.4).stroke("#666");
    doc.font("Helvetica-Bold").fontSize(8.5).text(text, cx + 4, y + 4.5, { width: cw - 8, align, lineBreak: false });
  };
  const widths: [number, number] = [w * 0.55, w * 0.45];
  cell("MONEY REMITTED", x, widths[0], "left"); cell("TOTAL", x + widths[0], widths[1], "center");
  for (const d of [1000, 500, 200, 100, 50, 20, 10, 5, 1]) { y += rowH; cell(`${d} x   =`, x, widths[0], "right"); cell("", x + widths[0], widths[1], "left"); }
  y += rowH; cell("TOTAL:", x, widths[0], "right"); cell("", x + widths[0], widths[1], "left");
  doc.y = y + rowH;
}

/** One PDF for the chosen sheets, each starting on its own page. */
export function sheetsPdf(sheets: ReportDto[], preparedBy?: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: MARGIN, autoFirstPage: false });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    sheets.forEach((r) => { doc.addPage(); sheetPage(doc, r, preparedBy); });
    doc.end();
  });
}
