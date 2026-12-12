-- CreateTable
CREATE TABLE `FormPrint` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `copies` INTEGER NOT NULL,
    `printedById` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `FormPrint_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `FormPrint` ADD CONSTRAINT `FormPrint_printedById_fkey` FOREIGN KEY (`printedById`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
