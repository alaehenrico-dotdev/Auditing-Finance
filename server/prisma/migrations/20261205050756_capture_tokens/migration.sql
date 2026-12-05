-- CreateTable
CREATE TABLE `CaptureToken` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `tokenHash` CHAR(64) NOT NULL,
    `expenseLineId` INTEGER NULL,
    `incomeLineId` INTEGER NULL,
    `createdById` INTEGER NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `photos` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `CaptureToken_tokenHash_key`(`tokenHash`),
    INDEX `CaptureToken_expiresAt_idx`(`expiresAt`),
    INDEX `CaptureToken_expenseLineId_idx`(`expenseLineId`),
    INDEX `CaptureToken_incomeLineId_idx`(`incomeLineId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `CaptureToken` ADD CONSTRAINT `CaptureToken_expenseLineId_fkey` FOREIGN KEY (`expenseLineId`) REFERENCES `ExpenseLine`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CaptureToken` ADD CONSTRAINT `CaptureToken_incomeLineId_fkey` FOREIGN KEY (`incomeLineId`) REFERENCES `IncomeLine`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CaptureToken` ADD CONSTRAINT `CaptureToken_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
