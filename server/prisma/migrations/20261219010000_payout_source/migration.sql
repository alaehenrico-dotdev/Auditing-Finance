-- AlterTable: where a reimbursement payout came from. DRAWER is cash out of the sheet (every existing row); BANK, GCASH, PAYROLL and OTHER are recorded but take no cash from the sheet
ALTER TABLE `Withdrawal` ADD COLUMN `source` VARCHAR(20) NOT NULL DEFAULT 'DRAWER';
