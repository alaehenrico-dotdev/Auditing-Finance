-- AlterTable
ALTER TABLE `ExpenseLine` ADD COLUMN `returnedExcess` DECIMAL(12, 2) NOT NULL DEFAULT 0;

-- Done lines already returned their sukli.
UPDATE `ExpenseLine` SET `returnedExcess` = `returnedAmount` WHERE `status` = 'DONE';
