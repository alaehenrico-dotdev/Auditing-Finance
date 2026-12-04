-- Additive and safe: existing users keep working (false). New seeded accounts are created with true.
ALTER TABLE `User` ADD COLUMN `mustChangePassword` BOOLEAN NOT NULL DEFAULT false;
