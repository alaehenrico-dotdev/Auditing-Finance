-- destructive-ok: only widens the enum by one value appended at the end (CHEQUE); no row is removed or rewritten and every existing value keeps its meaning. Old code keeps working (it never sends CHEQUE). deploy.sh takes a verified backup before migrating.
ALTER TABLE `IncomeLine` MODIFY `paymentType` ENUM('CASH', 'GCASH', 'BANK', 'CREDIT', 'CHEQUE') NOT NULL DEFAULT 'CASH';
