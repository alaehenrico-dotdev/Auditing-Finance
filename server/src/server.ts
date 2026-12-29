import { createApp } from "./app.js";
import { config } from "./config.js";
import { prisma } from "./db.js";
import { startAutoBackup } from "./lib/autoBackup.js";
import { startDailyDigest } from "./lib/dailyDigest.js";
import { ensureUploadDir } from "./lib/proofStore.js";
import { sweepUploadTmp } from "./lib/uploadTemp.js";

// Fail at startup, not at the first upload, if receipts cannot be stored.
ensureUploadDir()
  .then(() => {
    const server = createApp().listen(config.port, "127.0.0.1", () => {
      console.log(`Finance API listening on http://127.0.0.1:${config.port}`);
    });
    void sweepUploadTmp();
    startAutoBackup();
    startDailyDigest();

    // A deploy or restart (SIGTERM) lets requests in flight finish and closes the database cleanly.
    let stopping = false;
    const stop = (signal: string) => {
      if (stopping) return;
      stopping = true;
      console.log(`${signal} received, shutting down`);
      const force = setTimeout(() => process.exit(1), 10_000);
      force.unref();
      server.close(() => { void prisma.$disconnect().finally(() => process.exit(0)); });
    };
    process.on("SIGTERM", () => stop("SIGTERM"));
    process.on("SIGINT", () => stop("SIGINT"));
  })
  .catch((e) => {
    console.error(`Cannot use the receipt folder ${config.uploadDir}:`, e);
    process.exit(1);
  });

process.on("unhandledRejection", (e) => { console.error("Unhandled rejection:", e); });
