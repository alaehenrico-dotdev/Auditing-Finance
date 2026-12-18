import type { BackupStatus } from "./types";

const when = (iso: string) => new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });

/** Admin only: is the automatic backup running, did the last one read back correctly, and is there a copy off this disk. */
export function BackupHealth({ status }: { status: BackupStatus }) {
  const { last } = status;
  const failed = last && !last.ok;
  const offsiteFailed = last?.offsite === "failed";
  const problem = failed || offsiteFailed || status.overdue;
  return (
    <div className={`bk-health ${problem ? "bad" : "ok"}`} role="status">
      <p>
        {failed ? <><strong>The last backup failed.</strong> {last.error}</>
          : !status.autoOn ? "Automatic backups are off."
          : status.overdue ? <><strong>The automatic backup is late.</strong> {status.newestAuto ? `The newest is from ${when(status.newestAuto)}.` : "There is none yet."}</>
          : <>Automatic backup is on. The newest is from {status.newestAuto ? when(status.newestAuto) : "not yet made"}. Each backup is read back and checked as soon as it is written.</>}
      </p>
      <p>
        {!status.offsiteOn ? "No off-site copy is set up. A backup on the same disk does not protect against losing the disk (set OFFSITE_BACKUP_DIR on the server)."
          : offsiteFailed ? <><strong>The off-site copy failed.</strong> Check that the folder is reachable and has room.</>
          : "Each backup is also copied to the off-site folder."}
      </p>
    </div>
  );
}
