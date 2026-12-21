import type { IconName } from "../Icon";
import type { Role } from "../types";

export interface FlowStep {
  title: string;
  text: string;
  /** Short rules that keep the sheet correct. */
  tips: string[];
  /** Main picture, plus two smaller ones around it. */
  icon: IconName;
  around: [IconName, IconName];
}

const ENCODER: FlowStep[] = [
  { title: "Start the day", icon: "wallet", around: ["calendar", "history"],
    text: "Open today's sheet and fill in the Starting cash slip first.",
    tips: ["Every new day starts at zero. Nothing carries by itself.", "Choose Previous sheet's cash, or type an amount with a note (it is flagged for the admin).", "With an earlier sheet and no choice, the sheet cannot be submitted.", "One sheet per date."] },
  { title: "Record Nagastos", icon: "slip", around: ["file", "plus"],
    text: "Each cash advance is one line, written on a numbered cash advance slip.",
    tips: ["Use a slip number that is not used yet (SL-...).", "The line stays Pending until the person remits.", "The badge shows the days left to liquidate. Overdue lines are flagged.", "A wrong Pending line can be removed with the X."] },
  { title: "Record Pumasok na Pera", icon: "receipt", around: ["qr", "upload"],
    text: "Each sale or delivery is one line with its own PN slip.",
    tips: ["Cash counts in Money Remit. GCash, Bank and Utang do not.", "Cheque counts only if you set Add to expected remit? to Yes.", "Attach the receipt photo, or scan the QR code with a phone.", "A cheque needs a photo of the cheque."] },
  { title: "Estimated sales", icon: "scale", around: ["clock", "check"],
    text: "A delivery sent out with a slip can carry an Estimated amount.",
    tips: ["It stays Pending and counts for nothing until you press Mark done.", "Mark done records the money received and adds it to the totals.", "Short or over the estimate needs a reason."] },
  { title: "Mark Nagastos done", icon: "approve", around: ["check", "receipt"],
    text: "When the person remits, press Mark done on their line.",
    tips: ["It needs a slip number and at least one receipt photo.", "Enter what was spent and what was returned. The line then locks.", "Undo puts it back to Pending, frees the slip and keeps the receipts.", "Spending more than given creates an amount owed to the person."] },
  { title: "Pay back an overspend", icon: "wallet", around: ["cashin", "history"],
    text: "Open the Reimburse tab to see what is owed and to pay it.",
    tips: ["Pay from the drawer, or record a bank, GCash or payroll payment.", "Only drawer payouts take cash off the sheet.", "A mistake is voided with a reason, never deleted."] },
  { title: "Withdraw cash", icon: "cashin", around: ["wallet", "x"],
    text: "Cash taken out of the drawer is a withdrawal, entered with the shared passcode.",
    tips: ["It comes off the expected Money Remit.", "Allowed on open sheets and on the latest approved sheet.", "Voided with a reason if it was a mistake. Never deleted."] },
  { title: "Submit to the admin", icon: "send", around: ["eye", "save"],
    text: "Check the totals and Money Remit, then press Submit.",
    tips: ["Fix any warning first: missing slip, name, receipt or short/over reason.", "After submitting, the sheet is read-only for everyone.", "The system computes all totals. Do not rely on your own math."] },
  { title: "Approved or returned", icon: "reopen", around: ["approve", "back"],
    text: "The admin approves the sheet, or returns it with a reason.",
    tips: ["A returned sheet comes back to you: fix it and submit again.", "An approved sheet is locked. The admin can reopen it with a reason.", "Tomorrow's starting cash comes from the approved sheet."] },
];

const ADMIN: FlowStep[] = [
  { title: "Your role", icon: "settings", around: ["eye", "approve"],
    text: "Admins check the encoders' work. You review, approve or return sheets. You do not fill them in.",
    tips: ["You never see draft sheets, only submitted ones.", "You cannot edit lines, and you cannot approve your own sheet.", "Every action you take is written to the audit log."] },
  { title: "Sheets waiting", icon: "open", around: ["file", "clock"],
    text: "Submitted sheets show a number on the Sheets tab. Open one to review it.",
    tips: ["The number counts sheets waiting for approval.", "Use search and the date range to find an older sheet.", "The Dashboard gives a quick overview before you start."] },
  { title: "Review the sheet", icon: "eye", around: ["receipt", "scale"],
    text: "Read the lines, receipts, withdrawals and totals before deciding.",
    tips: ["Open the receipts and check them against the lines.", "Totals and Money Remit are computed by the system, not typed in.", "Variance (received minus expected) is shown, not hidden.", "Check each Done expense has its slip and receipt."] },
  { title: "Approve or return", icon: "approve", around: ["check", "undo"],
    text: "Approve a correct sheet, or return it with a required reason.",
    tips: ["Record the Money Remit actually received when you approve.", "A returned sheet goes back to the encoder to fix and submit again.", "Write a clear reason so the encoder knows what to correct."] },
  { title: "Reopen an approved sheet", icon: "reopen", around: ["history", "x"],
    text: "If an approved sheet turns out to be wrong, reopen it.",
    tips: ["A reason is required and is kept in the audit log.", "Reopened sheets appear in the To review list.", "Only withdrawals and deposits can change on an approved sheet."] },
  { title: "Add a deposit", icon: "cashin", around: ["wallet", "settings"],
    text: "A float or top-up is an admin-only deposit, entered with the shared passcode.",
    tips: ["Allowed on the latest approved sheet.", "Every deposit is recorded and can be filtered in the audit log.", "Depositing on a sheet you approved is flagged for review."] },
  { title: "Monitoring", icon: "trend", around: ["calendar", "search"],
    text: "Read a period day by day at Monitoring.",
    tips: ["Each start should equal the previous approved closing cash.", "Every Money Remit should equal its parts.", "Days with no sheet are listed.", "To review lists returns, reopens, voided withdrawals and changes after approval."] },
  { title: "Slips", icon: "slip", around: ["file", "check"],
    text: "Cash advance and Pumasok slips are numbered, so none can be used twice.",
    tips: ["Check which slip numbers are used and which are free.", "A used slip number cannot be reused on another line."] },
  { title: "Exports and audit log", icon: "download", around: ["file", "history"],
    text: "Export sheets and read the full trail of who changed what.",
    tips: ["Exports to CSV or PDF are kept in the history and can be downloaded again.", "The audit log is read-only and can be filtered, for example by Deposit added."] },
  { title: "Backups and settings", icon: "save", around: ["upload", "settings"],
    text: "Keep the data safe in Settings.",
    tips: ["Make a backup before any big change. The system also backs up daily.", "Restore and Fresh start need your password and a typed word.", "Change the shared passcode here."] },
];

export const flowFor = (role: Role): FlowStep[] => (role === "ADMIN" ? ADMIN : ENCODER);
