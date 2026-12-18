import { describe, expect, it } from "vitest";
import { alertEmail, esc, peso, sheetSubmittedEmail } from "./mailTemplate.js";

const sheet = { id: 7, no: 12, date: "2026-12-12", preparedBy: "Ana <b>Cruz</b>", submittedAt: new Date("2026-12-12T09:30:00Z"), totalBenta: "15234.5", totalGastos: "1200", moneyRemit: "14034.50", appUrl: "https://finance.example.com" };

describe("mail template", () => {
  it("formats pesos", () => { expect(peso("15234.5")).toBe("₱ 15,234.50"); expect(peso("x")).toBe("₱ 0.00"); });
  it("escapes HTML", () => expect(esc(`<a href="x">&`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;"));
  it("never lets a name inject markup", () => {
    const { html } = sheetSubmittedEmail(sheet);
    expect(html).not.toContain("<b>Cruz</b>");
    expect(html).toContain("Ana &lt;b&gt;Cruz&lt;/b&gt;");
  });
  it("links to the sheet, shows the figures and has a plain-text twin", () => {
    const m = sheetSubmittedEmail(sheet);
    expect(m.subject).toBe("Sheet #12 for 2026-12-12 is waiting for approval");
    expect(m.html).toContain('href="https://finance.example.com/admin/reports/7"');
    for (const part of ["₱ 15,234.50", "₱ 1,200.00", "₱ 14,034.50"]) { expect(m.html).toContain(part); expect(m.text).toContain(part); }
    expect(m.text).toContain("https://finance.example.com/admin/reports/7");
  });
});

describe("alertEmail", () => {
  const mail = alertEmail({ badge: "Missing", tone: "warn", title: "2 days have no sheet", intro: "Check <them>.", items: [{ text: "Mon 7 Dec", path: "/admin/monitoring" }, { text: "Tue <8 Dec>" }], appUrl: "https://finance.example.com" });
  it("escapes text and links the lines that have a path", () => {
    expect(mail.html).not.toContain("<them>");
    expect(mail.html).toContain("Tue &lt;8 Dec&gt;");
    expect(mail.html).toContain('href="https://finance.example.com/admin/monitoring"');
  });
  it("has a subject and a plain-text twin", () => {
    expect(mail.subject).toBe("Finance: 2 days have no sheet");
    expect(mail.text).toContain("- Mon 7 Dec (https://finance.example.com/admin/monitoring)");
  });
});
