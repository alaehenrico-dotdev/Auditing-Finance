-- AlterTable
ALTER TABLE `ExpenseLine` ADD COLUMN `liquidatedAmount` DECIMAL(12, 2) NOT NULL DEFAULT 0;

-- Done lines were fully accounted for: what was spent is what was given minus the sukli.
UPDATE `ExpenseLine` SET `liquidatedAmount` = `amount` - `returnedAmount` WHERE `status` = 'DONE';
