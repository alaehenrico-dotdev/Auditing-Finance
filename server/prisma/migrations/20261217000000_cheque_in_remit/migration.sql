-- AlterTable: a cheque sale can be counted in the expected Money Remit (true) or only recorded (false, the default)
ALTER TABLE `IncomeLine` ADD COLUMN `chequeInRemit` BOOLEAN NOT NULL DEFAULT false;
