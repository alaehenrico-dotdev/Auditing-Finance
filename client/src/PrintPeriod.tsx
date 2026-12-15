import { PrintSheet } from "./PrintSheet";
import { SETTLE_ENABLED } from "./lib/features";
import { computeSheet, toCents } from "./lib/money";
import { isPendingIncome, seedFields } from "./lib/sheetFields";
import type { ReportDto } from "./types";

/** One saved sheet as its printed page, built from the server's copy (the same figures the screen shows). */
function SheetPage({ report, preparedBy }: { report: ReportDto; preparedBy: string }) {
  const f = seedFields(report, null);
  const totals = computeSheet({
    incomes: f.incomes.filter((l) => !isPendingIncome(l)).map((l) => ({ payment: l.paymentType, chequeInRemit: l.chequeInRemit, amount: l.amount })),
    expenses: f.expenses.map((l) => ({ category: l.category, amount: l.amount })),
    allowance: f.allowance,
    cashIns: f.cashIns,
    returned: f.expenses.filter((l) => l.status === "DONE").map((l) => ({ amount: l.returnedAmount })),
    withdrawn: toCents(report.totals.totalWithdrawn),
  });
  const pendingCents = f.expenses.filter((l) => l.status === "PENDING").reduce((a, l) => a + toCents(l.amount), 0);
  return (
    <PrintSheet
      report={report} preparedBy={preparedBy} branch={f.branch} timeStart={f.timeStart} timeEnd={f.timeEnd} otApproved={f.otApproved} otBy={f.otBy}
      expenses={f.expenses} incomes={f.incomes} cashIns={f.cashIns} totals={totals} remarks={f.remarks}
      showStatus={SETTLE_ENABLED || f.expenses.some((l) => l.status === "DONE")} pendingCents={pendingCents}
    />
  );
}

/** A week or month of sheets printed back to back, one page set per day, each with every detail of the daily report. */
export function PrintPeriod({ reports, preparedBy }: { reports: ReportDto[]; preparedBy: string }) {
  return <>{reports.map((r) => <SheetPage key={r.id} report={r} preparedBy={preparedBy} />)}</>;
}
