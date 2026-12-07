-- AlterTable
ALTER TABLE `Report` ADD COLUMN `cashIn` DECIMAL(12, 2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE `CashInLine` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `reportId` INTEGER NOT NULL,
    `lineNo` INTEGER NOT NULL,
    `source` VARCHAR(191) NOT NULL,
    `note` VARCHAR(191) NULL,
    `amount` DECIMAL(12, 2) NOT NULL,

    UNIQUE INDEX `CashInLine_reportId_lineNo_key`(`reportId`, `lineNo`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `CashInLine` ADD CONSTRAINT `CashInLine_reportId_fkey` FOREIGN KEY (`reportId`) REFERENCES `Report`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
