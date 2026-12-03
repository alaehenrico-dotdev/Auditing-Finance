/*
  Warnings:

  - You are about to drop the column `description` on the `IncomeLine` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE `IncomeLine` DROP COLUMN `description`,
    ADD COLUMN `vehicle` VARCHAR(191) NULL;
