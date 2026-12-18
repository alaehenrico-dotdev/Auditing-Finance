/** The emails the app sends: an HTML body (inline styles and tables, so mail apps render it) and a plain-text twin. */
export interface SubmittedSheet {
  id: number; no: number; date: string; preparedBy: string; submittedAt: Date | null;
  totalBenta: string; totalGastos: string; moneyRemit: string;
  /** The app's address, no trailing slash; the button links to the sheet under it. */
  appUrl: string;
}

const GOLD = "#d99a0b";
const INK = "#1f1d16";

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const peso = (v: string) => {
  const n = Number(v);
  return `₱ ${(Number.isFinite(n) ? n : 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const longDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-PH", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
const stamp = (d: Date) => d.toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });

function shell(preheader: string, inner: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:#f3f1ea;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${INK};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f1ea;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:#ffffff;border:1px solid #e6e1d3;">
<tr><td style="background-color:${INK};background-image:linear-gradient(90deg,#1f1d16 0%,#2b2618 55%,#4a3a14 100%);padding:14px 28px;border-bottom:2px solid ${GOLD};"><span style="color:${GOLD};font-size:13px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">Auditing &amp; Finance</span></td></tr>
${inner}
<tr><td style="padding:18px 28px;background:#faf8f2;border-top:1px solid #eee9da;color:#8a8470;font-size:12px;line-height:1.5;">You get this because your address is set for notifications. An admin can change or turn it off in Settings &gt; Notifications.</td></tr>
</table></td></tr></table></body></html>`;
}

const row = (label: string, value: string) =>
  `<tr><td style="padding:7px 0;color:#8a8470;font-size:13px;width:38%;">${label}</td><td style="padding:7px 0;font-size:14px;font-weight:600;">${value}</td></tr>`;

const tile = (label: string, value: string, strong = false) =>
  `<td style="padding:0 4px;width:33.3%;"><div style="border:1px solid ${strong ? GOLD : "#e6e1d3"};background:${strong ? "#fff8e6" : "#faf8f2"};padding:12px 10px;text-align:center;"><div style="font-size:11px;color:#8a8470;text-transform:uppercase;letter-spacing:.6px;">${label}</div><div style="font-size:16px;font-weight:700;margin-top:4px;white-space:nowrap;">${value}</div></div></td>`;

export function sheetSubmittedEmail(s: SubmittedSheet): { subject: string; text: string; html: string } {
  const day = longDay(s.date);
  const when = s.submittedAt ? stamp(s.submittedAt) : "";
  const link = `${s.appUrl}/admin/reports/${s.id}`;
  const subject = `Sheet #${s.no} for ${s.date} is waiting for approval`;
  const text = [
    `${s.preparedBy} submitted the sheet for ${day} (#${s.no}).`, "",
    `Total Benta:  ${peso(s.totalBenta)}`, `Total Gastos: ${peso(s.totalGastos)}`, `Expected Money Remit: ${peso(s.moneyRemit)}`, "",
    `Review and approve it: ${link}`,
  ].join("\n");
  const html = shell(`${s.preparedBy} submitted the sheet for ${s.date}. Expected Money Remit ${peso(s.moneyRemit)}.`, `
<tr><td style="padding:28px 28px 8px;">
<span style="display:inline-block;background:#fff3cd;color:#7a5a00;font-size:11px;font-weight:700;letter-spacing:.8px;text-transform:uppercase;padding:4px 10px;">Waiting for approval</span>
<h1 style="margin:12px 0 4px;font-size:22px;line-height:1.25;">${esc(day)}</h1>
<p style="margin:0;color:#6b6552;font-size:14px;">Sheet #${s.no} was submitted by <strong>${esc(s.preparedBy)}</strong>.</p></td></tr>
<tr><td style="padding:16px 28px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${tile("Total Benta", peso(s.totalBenta))}${tile("Total Gastos", peso(s.totalGastos))}${tile("Money Remit", peso(s.moneyRemit), true)}</tr></table></td></tr>
<tr><td style="padding:12px 28px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #eee9da;">
${row("Sheet date", esc(s.date))}${row("Sheet", `#${s.no}`)}${row("Prepared by", esc(s.preparedBy))}${when ? row("Submitted", esc(when)) : ""}
</table></td></tr>
<tr><td style="padding:20px 28px 28px;"><a href="${esc(link)}" style="display:inline-block;background:${GOLD};color:#1a1a1a;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;">Review sheet</a>
<p style="margin:12px 0 0;color:#8a8470;font-size:12px;">Money Remit is the expected amount. The cash received is confirmed when you approve.</p></td></tr>`);
  return { subject, text, html };
}

export function testEmail(): { subject: string; text: string; html: string } {
  const text = "This is a test. You will get an email like this when an encoder submits a sheet.";
  const html = shell("Test notification", `
<tr><td style="padding:28px;"><span style="display:inline-block;background:#dff3e2;color:#1e6b2b;font-size:11px;font-weight:700;letter-spacing:.8px;text-transform:uppercase;padding:4px 10px;">Test</span>
<h1 style="margin:12px 0 6px;font-size:22px;">Email notifications work</h1>
<p style="margin:0;color:#6b6552;font-size:14px;line-height:1.5;">You will get a message like this, with the sheet's totals and a button to review it, whenever an encoder submits a sheet.</p></td></tr>`);
  return { subject: "Finance: test notification", text, html };
}

export interface AlertMail {
  /** Short label in the coloured tag, e.g. "Backup failed". */
  badge: string;
  tone: "warn" | "bad";
  title: string;
  intro: string;
  /** Plain text lines; each is escaped. A line may end in a path that becomes a link under appUrl: {text, path}. */
  items: { text: string; path?: string }[];
  appUrl: string;
}

const TONES = { warn: { bg: "#fff3cd", fg: "#7a5a00" }, bad: { bg: "#fde2e0", fg: "#9b1c13" } };

/** A short notice for the admin: a tag, a title, a few lines. Used by the morning digest and the system alerts. */
export function alertEmail(a: AlertMail): { subject: string; text: string; html: string } {
  const tone = TONES[a.tone];
  const link = (i: AlertMail["items"][number]) => (i.path ? `${a.appUrl}${i.path}` : "");
  const text = [a.title, "", a.intro, "", ...a.items.map((i) => `- ${i.text}${i.path ? ` (${link(i)})` : ""}`)].join("\n");
  const list = a.items.map((i) => `<li style="margin:4px 0;">${i.path ? `<a href="${esc(link(i))}" style="color:#7a5a00;">${esc(i.text)}</a>` : esc(i.text)}</li>`).join("");
  const html = shell(a.title, `
<tr><td style="padding:28px 28px 8px;">
<span style="display:inline-block;background:${tone.bg};color:${tone.fg};font-size:11px;font-weight:700;letter-spacing:.8px;text-transform:uppercase;padding:4px 10px;">${esc(a.badge)}</span>
<h1 style="margin:12px 0 6px;font-size:22px;line-height:1.25;">${esc(a.title)}</h1>
<p style="margin:0;color:#6b6552;font-size:14px;line-height:1.5;">${esc(a.intro)}</p></td></tr>
<tr><td style="padding:8px 28px 24px;"><ul style="margin:0;padding-left:20px;font-size:14px;line-height:1.5;">${list}</ul></td></tr>`);
  return { subject: `Finance: ${a.title}`, text, html };
}
