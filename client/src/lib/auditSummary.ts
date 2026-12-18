import { PAYOUT_SOURCE_LABEL } from "./labels";
import { formatPeso, toCents } from "./money";

type D = Record<string, unknown>;
const peso = (v: unknown) => `₱${formatPeso(toCents(String(v ?? "0")))}`;
const str = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : "");
const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const size = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const who = (d: D) => [str(d.name) || "Line", d.lineNo ? `(line ${d.lineNo})` : ""].filter(Boolean).join(" ");

/** Splits "key: value" facts into short readable lines for the audit log. Unknown shapes fall back to "Key: value". */
export function auditSummary(action: string, detail: unknown): string[] {
  if (detail === null || typeof detail !== "object") return [];
  const d = detail as D;
  const out: string[] = [];
  const add = (s: string | false | "") => { if (s) out.push(s); };

  switch (action) {
    case "CREATE": add(str(d.date) && `Sheet for ${d.date}`); break;
    case "SAVE":
      add(`${plural(num(d.expenses), "expense")}, ${plural(num(d.incomes), "sale")}`);
      add(`Money Remit ${peso(d.moneyRemit)} · Sukli ${peso(d.sukli)}`);
      if (Array.isArray(d.changes)) d.changes.forEach((c) => add(str(c)));
      add(num(d.moreChanges) > 0 && `…and ${num(d.moreChanges)} more changes`);
      break;
    case "LIQUIDATE":
      add(`${who(d)}: spent ${peso(d.liquidated)} of ${peso(d.amount)}`);
      add(`Balance ${peso(d.balance)}${toCents(String(d.returnedExcess ?? "0")) ? ` · excess returned ${peso(d.returnedExcess)}` : ""}`);
      add(str(d.note) && `“${str(d.note)}”`);
      break;
    case "SETTLE":
      add(`${who(d)}: ${peso(d.amount)} marked Done`);
      add([str(d.slip) && `Slip ${d.slip}`, `Sukli ${peso(d.returned)}`, d.receipts !== undefined && plural(num(d.receipts), "receipt")].filter(Boolean).join(" · "));
      add(str(d.note) && `“${str(d.note)}”`);
      break;
    case "UNSETTLE":
      add(`${who(d)}: ${peso(d.amount)} put back to Pending`);
      add(str(d.slipReleased) && `Slip ${d.slipReleased} freed`);
      add(str(d.reason) && `Reason: ${str(d.reason)}`);
      break;
    case "PUBLISH": {
      const t = (d.totals ?? {}) as D;
      add(`${plural(num(d.expenses), "expense")}, ${plural(num(d.incomes), "sale")}`);
      add(t.moneyRemit !== undefined && `Money Remit ${peso(t.moneyRemit)}`);
      break;
    }
    case "APPROVE":
      add(`Money Remit ${peso(d.moneyRemit)} · Received ${peso(d.received)}`);
      add(toCents(String(d.variance ?? "0")) !== 0 && `Variance ${peso(d.variance)}`);
      add(str(d.note));
      break;
    case "RETURN": case "REOPEN":
      add(str(d.reason) && `Reason: ${str(d.reason)}`);
      add(str(d.from) && `Was ${String(d.from).toLowerCase()}`);
      break;
    case "RECEIPT":
      if (d.removedExpense) {
        add(`${who(d)}: expense removed together with its ${plural(num(d.removed), "receipt")} (the files were deleted)`);
        break;
      }
      if (d.removedSale) {
        add(`${who(d)}: sale removed together with its ${plural(num(d.removed), "receipt")} (the files were deleted)`);
        break;
      }
      add(`${who(d)}: ${d.removed ? "receipt removed" : `${plural(num(d.added), "receipt")} added`}${d.source === "phone" ? " from the phone" : ""}`);
      add(`${plural(num(d.receipts), "receipt")} on the line`);
      break;
    case "WITHDRAW": case "WITHDRAW_VOID":
      add(`${peso(d.amount)} ${action === "WITHDRAW" ? "taken out of" : "put back into"} Money Remit`);
      add(str(d.reason) && `Reason: ${str(d.reason)}`);
      add(`Money Remit now ${peso(d.moneyRemitAfter)}`);
      break;
    case "PAYBACK": case "PAYBACK_VOID":
      add(`${peso(d.amount)} ${action === "PAYBACK" ? "paid back" : "payout cancelled"} by ${PAYOUT_SOURCE_LABEL[str(d.source)] ?? (str(d.source) || "another way")}: no cash taken from the sheet`);
      add(str(d.reason) && `Reason: ${str(d.reason)}`);
      break;
    case "CASH_IN":
      add(`${peso(d.amount)} from ${str(d.name) || "unknown"}${str(d.note) ? ` (${str(d.note)})` : ""} added to Money Remit`);
      add(`Money Remit now ${peso(d.moneyRemitAfter)}`);
      break;
    case "BACKUP":
      add(`${str(d.name)} · ${d.withReceipts ? "with receipts" : "database only"} · ${size(num(d.size))}`);
      add(d.missingReceipts ? `${plural(num(d.missingReceipts), "receipt file")} missing from disk` : "");
      break;
    case "OPENING":
      add(`Starting cash ${peso(d.from)} -> ${peso(d.to)}`);
      add(d.choice === "MANUAL" ? `Typed by the encoder${str(d.reason) ? `: ${d.reason}` : ""}` : d.choice === "PREVIOUS" ? "Previous sheet's Money Remit, not approved yet" : "");
      break;
    case "RESET":
      add(`Cleared ${plural(num(d.sheets), "sheet")}, ${plural(num(d.expenses), "expense")}, ${plural(num(d.sales), "sale")}, ${plural(num(d.deposits), "deposit")}, ${plural(num(d.withdrawals), "withdrawal")}`);
      add(str(d.backup) && `Undo copy: ${d.backup}`);
      break;
    case "RESTORE":
      add(str(d.source) && `From ${d.source}`);
      add(str(d.safetyBackup) && `Safety copy: ${d.safetyBackup}`);
      break;
    case "EXPORT":
      add(`${str(d.kind) || "Sheets"} ${d.from ?? ""} to ${d.to ?? ""} · ${plural(num(d.rows), "row")}`);
      break;
    case "GENERATE_SLIPS": add(`${plural(num(d.count), "slip")}: ${d.from} to ${d.to}`); break;
    case "EXPORT_PDF": add(`Sheet exported as PDF (${str(d.status) || "sheet"})`); break;
    case "PRINT_FORMS": add(`${plural(num(d.copies), "form")} printed`); break;
    case "PRINT_SLIPS": add(`${plural(num(d.count), "slip")} printed`); break;
    case "REPRINT_SLIPS":
      add(`Copy ${d.copy}${num(d.alreadyUsed) ? ` · ${plural(num(d.alreadyUsed), "slip")} already used` : ""}`);
      add(str(d.reason) && `Reason: ${str(d.reason)}`);
      break;
    case "INCOME_DONE":
      add(`${who(d)}: estimated ${peso(d.estimated)} · received ${peso(d.amount)}`);
      add(toCents(String(d.gap ?? "0")) !== 0 && `${toCents(String(d.gap)) < 0 ? "Short" : "Over"} by ${peso(String(d.gap).replace("-", ""))}`);
      add(str(d.note) && `Reason: ${str(d.note)}`);
      break;
    default:
      for (const [k, v] of Object.entries(d)) if (typeof v !== "object" && v !== "" && v !== null) out.push(`${k.replace(/([A-Z])/g, " $1").toLowerCase().replace(/^./, (c) => c.toUpperCase())}: ${v}`);
  }
  return out;
}
