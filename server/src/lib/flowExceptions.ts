export interface ExceptionEvent { action: string; sheetId: number; userId: number; userName: string; at: Date; detail: Record<string, unknown> }
export interface ExceptionSheet { id: number; date: string; approvedById: number | null }
export interface FlowException { id: number; date: string; at: string; text: string }

const peso = (v: unknown) => `PHP ${String(v ?? "")}`;
const why = (d: Record<string, unknown>) => (typeof d.reason === "string" && d.reason ? `: ${d.reason}` : "");

/**
 * What a manager should look at, taken from the audit trail: sheets sent back or reopened, withdrawals that were voided
 * or made after approval, and deposits made after approval or by the admin who approved the same sheet, and a starting cash the encoder typed instead of the previous sheet's.
 */
export function flowExceptions(sheets: ExceptionSheet[], events: ExceptionEvent[]): FlowException[] {
  const byId = new Map(sheets.map((s) => [s.id, s]));
  const out: FlowException[] = [];
  for (const e of events) {
    const sheet = byId.get(e.sheetId);
    if (!sheet) continue;
    const by = e.userName;
    const text =
      e.action === "RETURN" ? `Returned by ${by}${why(e.detail)}`
      : e.action === "REOPEN" ? `Reopened by ${by}${why(e.detail)}`
      : e.action === "WITHDRAW_VOID" ? `Withdrawal of ${peso(e.detail.amount)} voided by ${by}${why(e.detail)}`
      : e.action === "WITHDRAW" && e.detail.afterApproval ? `Withdrawal of ${peso(e.detail.amount)} by ${by} after approval${why(e.detail)}`
      : e.action === "OPENING" && e.detail.choice === "MANUAL" ? `Starting cash typed by ${by}: ${peso(e.detail.to)} instead of the previous sheet's ${peso(e.detail.previous)}${why(e.detail)}`
      : e.action === "CASH_IN" && e.detail.afterApproval ? `Deposit of ${peso(e.detail.amount)} by ${by} after approval`
      : e.action === "CASH_IN" && sheet.approvedById === e.userId ? `Deposit of ${peso(e.detail.amount)} by ${by}, who also approved this sheet`
      : "";
    if (text) out.push({ id: sheet.id, date: sheet.date, at: e.at.toISOString(), text });
  }
  return out;
}
