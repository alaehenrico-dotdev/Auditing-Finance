import { api } from "../api";
import { copyWithReceipts, isPcCopyDue, markPcCopy, saveCopy, saveCopySilently, silentFolder } from "./pcCopy";

/** Makes a backup on the server and saves the same file on this PC. The backup stays on the server even if saving here is cancelled. */
export async function backupToPc(withReceipts: boolean) {
  const { backup } = await api.createBackup(withReceipts);
  const where = await saveCopy(backup.name, await api.fetchBackup(backup.name));
  markPcCopy();
  return { where, missingReceipts: backup.missingReceipts };
}

/** The month-end copy. Only when the browser already allows the folder: it never asks, so nothing is made that could not be saved. */
export async function monthEndCopy(): Promise<boolean> {
  if (!isPcCopyDue() || !(await silentFolder())) return false;
  const { backup } = await api.createBackup(copyWithReceipts());
  const saved = await saveCopySilently(backup.name, await api.fetchBackup(backup.name));
  if (saved) markPcCopy();
  return saved;
}
