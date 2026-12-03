-- Remitted now comes from Nagastos (sukli), not from typed lines.
DROP TABLE `RemitLine`;

ALTER TABLE `Report` DROP COLUMN `variance`;

ALTER TABLE `ExpenseLine` ADD COLUMN `returnedAmount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `returnNote` VARCHAR(191) NULL;

-- Lines already marked Done before this change returned nothing; say so rather than leave it blank.
UPDATE `ExpenseLine` SET `returnNote` = 'Marked Done before sukli was tracked' WHERE `status` = 'DONE';

UPDATE `Report` SET `totalRemitted` = 0;
