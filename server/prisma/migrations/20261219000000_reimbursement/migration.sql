-- AlterTable: what the person spent beyond what was given (owed to them), set when an expense is marked Done
ALTER TABLE `ExpenseLine` ADD COLUMN `owedAmount` DECIMAL(12, 2) NOT NULL DEFAULT 0;

-- AlterTable: a withdrawal can say which expense it paid back
ALTER TABLE `Withdrawal` ADD COLUMN `expenseLineId` INTEGER NULL;

-- CreateIndex
CREATE INDEX `Withdrawal_expenseLineId_idx` ON `Withdrawal`(`expenseLineId`);

-- AddForeignKey
ALTER TABLE `Withdrawal` ADD CONSTRAINT `Withdrawal_expenseLineId_fkey` FOREIGN KEY (`expenseLineId`) REFERENCES `ExpenseLine`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
