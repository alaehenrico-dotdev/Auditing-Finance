-- AlterTable
ALTER TABLE `IncomeLine` ADD COLUMN `estimatedAmount` DECIMAL(12, 2) NULL,
    ADD COLUMN `gapNote` VARCHAR(191) NULL,
    ADD COLUMN `status` ENUM('PENDING', 'DONE') NOT NULL DEFAULT 'DONE',
    ADD COLUMN `settledAt` DATETIME(3) NULL,
    ADD COLUMN `settledById` INTEGER NULL;

-- AddForeignKey
ALTER TABLE `IncomeLine` ADD CONSTRAINT `IncomeLine_settledById_fkey` FOREIGN KEY (`settledById`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
