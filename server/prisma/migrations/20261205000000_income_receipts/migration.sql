-- destructive-ok: no data is removed or rewritten. A foreign key is dropped and re-added unchanged, and ProofFile.expenseLineId is widened from NOT NULL to NULL (every existing value is kept). Backward compatible (old code keeps working); deploy.sh takes a verified backup first.
-- A receipt can now belong to a sales (Pumasok) line as well as an expense line. Exactly one of the two is set (checked by the app).
-- DropForeignKey
ALTER TABLE `ProofFile` DROP FOREIGN KEY `ProofFile_expenseLineId_fkey`;

-- AlterTable
ALTER TABLE `ProofFile` MODIFY `expenseLineId` INTEGER NULL,
    ADD COLUMN `incomeLineId` INTEGER NULL;

-- CreateIndex
CREATE INDEX `ProofFile_incomeLineId_idx` ON `ProofFile`(`incomeLineId`);

-- AddForeignKey
ALTER TABLE `ProofFile` ADD CONSTRAINT `ProofFile_expenseLineId_fkey` FOREIGN KEY (`expenseLineId`) REFERENCES `ExpenseLine`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ProofFile` ADD CONSTRAINT `ProofFile_incomeLineId_fkey` FOREIGN KEY (`incomeLineId`) REFERENCES `IncomeLine`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
