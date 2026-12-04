-- Database-level guards so bad money data is rejected even if a bug or a manual SQL edit tries to write it.
-- The app already validates these rules; this is the last line of defence. Additive only: no data is changed.
-- If existing rows violate a rule this migration fails (and the deploy aborts) instead of silently altering data.
ALTER TABLE `Report`
    ADD CONSTRAINT `chk_report_money_nonneg` CHECK (
        `allowance` >= 0 AND `totalBenta` >= 0 AND `cashBenta` >= 0 AND `nonCashBenta` >= 0
        AND `totalGastos` >= 0 AND `totalRemitted` >= 0
    ),
    ADD CONSTRAINT `chk_report_returned_has_reason` CHECK (`status` <> 'RETURNED' OR `returnReason` IS NOT NULL);

ALTER TABLE `ExpenseLine`
    ADD CONSTRAINT `chk_expense_amount_nonneg` CHECK (`amount` >= 0),
    ADD CONSTRAINT `chk_expense_returned_range` CHECK (`returnedAmount` >= 0 AND `returnedAmount` <= `amount`);

ALTER TABLE `IncomeLine`
    ADD CONSTRAINT `chk_income_amount_nonneg` CHECK (`amount` >= 0);
