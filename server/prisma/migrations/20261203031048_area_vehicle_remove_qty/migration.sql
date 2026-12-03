/*
  Warnings:

  - You are about to drop the column `qty` on the `ExpenseLine` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE `ExpenseLine` DROP COLUMN `qty`;

-- AlterTable
ALTER TABLE `IncomeLine` ADD COLUMN `area` VARCHAR(191) NULL;
