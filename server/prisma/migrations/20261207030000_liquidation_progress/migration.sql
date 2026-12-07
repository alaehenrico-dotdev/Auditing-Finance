-- AlterTable
ALTER TABLE `ExpenseLine` ADD COLUMN `progressAt` DATETIME(3) NULL,
    ADD COLUMN `progressById` INTEGER NULL;

-- AddForeignKey
ALTER TABLE `ExpenseLine` ADD CONSTRAINT `ExpenseLine_progressById_fkey` FOREIGN KEY (`progressById`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
