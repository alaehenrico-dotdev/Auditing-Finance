-- CreateIndex: the audit log's "What" filter and its list of actions read this instead of the whole table
CREATE INDEX `AuditLog_action_idx` ON `AuditLog`(`action`);
