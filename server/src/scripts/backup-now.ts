import { createBackup } from "../lib/backup.js";
import { prisma } from "../db.js";

// Used by deploy/deploy.sh: run from the CURRENT release before migrating, so the backup is made by code that matches the
// database as it is now. Exit code 0 only when a complete backup was written.
createBackup("pre-deploy")
  .then((b) => { console.log(`Backup ${b.name} written (${b.receipts} receipt file(s), ${b.missingReceipts} missing)`); })
  .catch((e) => { console.error("In-app backup failed:", e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
