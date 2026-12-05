-- AlterTable
ALTER TABLE `ProofFile` ADD COLUMN `removedAt` DATETIME(3) NULL,
    ADD COLUMN `removedById` INTEGER NULL;

-- AddForeignKey
ALTER TABLE `ProofFile` ADD CONSTRAINT `ProofFile_removedById_fkey` FOREIGN KEY (`removedById`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
