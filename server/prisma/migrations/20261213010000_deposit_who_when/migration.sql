-- AlterTable
ALTER TABLE `CashInLine` ADD COLUMN `addedAt` DATETIME(3) NULL,
    ADD COLUMN `addedById` INTEGER NULL;

-- CreateIndex
CREATE INDEX `CashInLine_addedAt_idx` ON `CashInLine`(`addedAt`);

-- AddForeignKey
ALTER TABLE `CashInLine` ADD CONSTRAINT `CashInLine_addedById_fkey` FOREIGN KEY (`addedById`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
