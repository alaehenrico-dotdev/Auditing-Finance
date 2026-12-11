-- AlterTable
ALTER TABLE `SlipBatch` ADD COLUMN `printedAt` DATETIME(3) NULL,
    ADD COLUMN `printedById` INTEGER NULL,
    ADD COLUMN `printCount` INTEGER NOT NULL DEFAULT 0;

-- AddForeignKey
ALTER TABLE `SlipBatch` ADD CONSTRAINT `SlipBatch_printedById_fkey` FOREIGN KEY (`printedById`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
