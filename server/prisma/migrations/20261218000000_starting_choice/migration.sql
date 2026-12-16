-- AlterTable: how the starting cash was chosen when the previous sheet is submitted but not yet approved
ALTER TABLE `Report` ADD COLUMN `startingChoice` ENUM('PREVIOUS', 'MANUAL') NULL,
    ADD COLUMN `startingNote` VARCHAR(191) NULL;
