-- AlterTable
ALTER TABLE `SlipBatch` ADD COLUMN `kind` ENUM('CASH_ADVANCE', 'PUMASOK') NOT NULL DEFAULT 'CASH_ADVANCE';

-- AlterTable
ALTER TABLE `IncomeLine` ADD COLUMN `slipId` INTEGER NULL;

-- CreateIndex
CREATE UNIQUE INDEX `IncomeLine_slipId_key` ON `IncomeLine`(`slipId`);

-- AddForeignKey
ALTER TABLE `IncomeLine` ADD CONSTRAINT `IncomeLine_slipId_fkey` FOREIGN KEY (`slipId`) REFERENCES `Slip`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
