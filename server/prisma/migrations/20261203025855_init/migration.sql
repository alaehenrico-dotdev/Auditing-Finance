-- CreateTable
CREATE TABLE `User` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(191) NOT NULL,
    `username` VARCHAR(191) NOT NULL,
    `passwordHash` VARCHAR(191) NOT NULL,
    `role` ENUM('ENCODER', 'ADMIN') NOT NULL DEFAULT 'ENCODER',
    `active` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `User_username_key`(`username`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Report` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `reportDate` DATE NOT NULL,
    `branch` VARCHAR(191) NULL,
    `status` ENUM('DRAFT', 'PUBLISHED', 'APPROVED', 'RETURNED') NOT NULL DEFAULT 'DRAFT',
    `timeStart` VARCHAR(5) NULL,
    `timeEnd` VARCHAR(5) NULL,
    `otApproved` BOOLEAN NOT NULL DEFAULT false,
    `otApprovedBy` VARCHAR(191) NULL,
    `allowance` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `remarks` TEXT NULL,
    `totalBenta` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `cashBenta` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `nonCashBenta` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `totalGastos` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `moneyRemit` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `preparedById` INTEGER NOT NULL,
    `publishedAt` DATETIME(3) NULL,
    `approvedById` INTEGER NULL,
    `approvedAt` DATETIME(3) NULL,
    `returnedById` INTEGER NULL,
    `returnedAt` DATETIME(3) NULL,
    `returnReason` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Report_reportDate_key`(`reportDate`),
    INDEX `Report_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ExpenseLine` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `reportId` INTEGER NOT NULL,
    `lineNo` INTEGER NOT NULL,
    `description` VARCHAR(191) NOT NULL,
    `category` ENUM('GAS', 'SUPPLIES', 'FARE', 'FOOD', 'OTHER') NOT NULL DEFAULT 'OTHER',
    `receiptNo` VARCHAR(191) NULL,
    `qty` INTEGER NULL,
    `amount` DECIMAL(12, 2) NOT NULL,

    UNIQUE INDEX `ExpenseLine_reportId_lineNo_key`(`reportId`, `lineNo`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `IncomeLine` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `reportId` INTEGER NOT NULL,
    `lineNo` INTEGER NOT NULL,
    `description` VARCHAR(191) NOT NULL,
    `paymentType` ENUM('CASH', 'GCASH', 'BANK', 'CREDIT') NOT NULL DEFAULT 'CASH',
    `ref` VARCHAR(191) NULL,
    `amount` DECIMAL(12, 2) NOT NULL,

    UNIQUE INDEX `IncomeLine_reportId_lineNo_key`(`reportId`, `lineNo`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AuditLog` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `action` VARCHAR(40) NOT NULL,
    `entity` VARCHAR(40) NOT NULL,
    `entityId` INTEGER NOT NULL,
    `detail` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `AuditLog_entity_entityId_idx`(`entity`, `entityId`),
    INDEX `AuditLog_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Report` ADD CONSTRAINT `Report_preparedById_fkey` FOREIGN KEY (`preparedById`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Report` ADD CONSTRAINT `Report_approvedById_fkey` FOREIGN KEY (`approvedById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Report` ADD CONSTRAINT `Report_returnedById_fkey` FOREIGN KEY (`returnedById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ExpenseLine` ADD CONSTRAINT `ExpenseLine_reportId_fkey` FOREIGN KEY (`reportId`) REFERENCES `Report`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `IncomeLine` ADD CONSTRAINT `IncomeLine_reportId_fkey` FOREIGN KEY (`reportId`) REFERENCES `Report`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AuditLog` ADD CONSTRAINT `AuditLog_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
