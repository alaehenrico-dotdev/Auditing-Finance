-- AlterTable
ALTER TABLE `Report` ADD COLUMN `totalRemitted` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `variance` DECIMAL(12, 2) NOT NULL DEFAULT 0;

-- Sheets saved before this feature have no remits recorded, so they are short by the whole Money Remit.
UPDATE `Report` SET `variance` = -`moneyRemit`;

-- CreateTable
CREATE TABLE `RemitLine` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `reportId` INTEGER NOT NULL,
    `lineNo` INTEGER NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `ref` VARCHAR(191) NULL,
    `amount` DECIMAL(12, 2) NOT NULL,

    UNIQUE INDEX `RemitLine_reportId_lineNo_key`(`reportId`, `lineNo`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `RemitLine` ADD CONSTRAINT `RemitLine_reportId_fkey` FOREIGN KEY (`reportId`) REFERENCES `Report`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
