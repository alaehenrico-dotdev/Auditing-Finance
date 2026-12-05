-- Each expense and sales line now has its own date (the day it happened). Existing lines take their sheet's date.
-- Additive: two new nullable columns, then a backfill that only fills the new column where it is still empty.
ALTER TABLE `ExpenseLine` ADD COLUMN `lineDate` DATE NULL;
ALTER TABLE `IncomeLine` ADD COLUMN `lineDate` DATE NULL;

UPDATE `ExpenseLine` e JOIN `Report` r ON r.`id` = e.`reportId` SET e.`lineDate` = r.`reportDate` WHERE e.`lineDate` IS NULL;
UPDATE `IncomeLine` i JOIN `Report` r ON r.`id` = i.`reportId` SET i.`lineDate` = r.`reportDate` WHERE i.`lineDate` IS NULL;
