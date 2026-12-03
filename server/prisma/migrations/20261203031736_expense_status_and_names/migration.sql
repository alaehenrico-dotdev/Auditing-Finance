-- Expense lines: "description" becomes "name" (who requested the money; the data is kept),
-- and each line gets a Pending/Done status with who settled it and when.
ALTER TABLE `ExpenseLine`
    CHANGE COLUMN `description` `name` VARCHAR(191) NOT NULL,
    ADD COLUMN `settledAt` DATETIME(3) NULL,
    ADD COLUMN `settledById` INTEGER NULL,
    ADD COLUMN `status` ENUM('PENDING', 'DONE') NOT NULL DEFAULT 'PENDING';

-- Income lines: new "name" (who remitted); "description" becomes an optional note.
-- Existing rows copy their old description into name so nothing is left blank.
ALTER TABLE `IncomeLine`
    ADD COLUMN `name` VARCHAR(191) NOT NULL DEFAULT '',
    MODIFY `description` VARCHAR(191) NOT NULL DEFAULT '';
UPDATE `IncomeLine` SET `name` = `description`;
ALTER TABLE `IncomeLine` ALTER COLUMN `name` DROP DEFAULT;

-- CreateIndex
CREATE INDEX `ExpenseLine_status_idx` ON `ExpenseLine`(`status`);

-- AddForeignKey
ALTER TABLE `ExpenseLine` ADD CONSTRAINT `ExpenseLine_settledById_fkey` FOREIGN KEY (`settledById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
