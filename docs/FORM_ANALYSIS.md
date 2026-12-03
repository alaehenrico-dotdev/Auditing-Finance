# Paper form to app mapping

Gaps in the paper form that this app closes:

- Unlabeled `=P` row: now an explicit, server-computed formula.
- No opening cash: `openingCash` field.
- No over/short: `variance` plus required remarks.
- No payment type: `PaymentType` on every income line (credit is excluded from the cash remit).
- No receipt reference: `receiptNo` on expense lines.
- Single "Checked by": now Prepared / Received / Checked, each with a user and timestamp.
- No serial number: `Report.id` is the printed sheet number.
- No correction rule: append-only `AuditLog`, locked reports.
- Gas outside the list: now an expense category.
