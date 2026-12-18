import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { useDialog } from "./Dialogs";
import { Icon } from "./Icon";
import { ListSkeleton, Spinner } from "./Loader";
import { useAuth } from "./auth";
import { BackupHealth } from "./BackupHealth";
import { useToast } from "./Toaster";
import { usePcCopyDue } from "./hooks/usePcCopy";
import { backupToPc } from "./lib/pcBackup";
import { canPickFolder, copyWithReceipts, lastPcCopy, setCopyWithReceipts } from "./lib/pcCopy";
import type { BackupFile, BackupStatus, RestoreResult, StorageUsage } from "./types";

const when = (iso: string) => new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });
const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const TABLE_LABEL: Record<string, string> = { User: "accounts", Report: "sheets", ExpenseLine: "expense lines", IncomeLine: "sales lines", CashInLine: "deposit lines", AuditLog: "history entries", Slip: "slips", SlipBatch: "print runs", ProofFile: "receipts" };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-PH", { dateStyle: "medium" });
const KIND_LABEL: Record<BackupFile["kind"], string> = { manual: "Backup made by hand", auto: "Automatic daily backup", "pre-deploy": "Taken before an update", "pre-restore": "Safety copy taken before a restore" };

/**
 * Settings section: back up the database and download a copy. Admins get a full backup and can restore one (password + the word
 * RESTORE). Encoders get a backup that leaves out the accounts, and cannot restore.
 */
export function BackupsPanel() {
  const { user } = useAuth();
  const isAdmin = user?.role === "ADMIN";
  const toast = useToast();
  const dialog = useDialog();
  const [files, setFiles] = useState<BackupFile[] | null>(null);
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [error, setError] = useState("");
  const [making, setMaking] = useState(false);
  const [withReceipts, setWithReceipts] = useState(copyWithReceipts);
  const due = usePcCopyDue();
  const last = lastPcCopy();
  const [downloading, setDownloading] = useState("");
  const [pick, setPick] = useState<{ name?: string; file?: File } | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [restoring, setRestoring] = useState(false);
  const [done, setDone] = useState<RestoreResult | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetPw, setResetPw] = useState("");
  const [resetWord, setResetWord] = useState("");
  const [resetting, setResetting] = useState(false);
  const [resetDone, setResetDone] = useState<{ counts: Record<string, number>; backup: string } | null>(null);
  const reset = async () => {
    setResetting(true);
    try {
      setResetDone(await api.resetSystem(resetPw));
      setResetOpen(false); setResetPw(""); setResetWord("");
      toast.ok("Fresh start done. Reloading…");
      // Reload so no sheet, list or count from before the reset stays on screen. Sign-in is kept.
      window.setTimeout(() => window.location.reload(), 1500);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The reset failed. Nothing was changed.");
    } finally {
      setResetting(false);
    }
  };

  const load = useCallback(() => {
    api.backups().then((r) => { setFiles(r.backups); setUsage(r.usage); setStatus(r.status); setError(""); }).catch((e) => setError(e instanceof Error ? e.message : "Could not load backups."));
  }, []);
  useEffect(load, [load]);

  const choose = (all: boolean) => { setWithReceipts(all); setCopyWithReceipts(all); };

  const make = async () => {
    setMaking(true);
    try {
      const { where, missingReceipts } = await backupToPc(withReceipts);
      const saved = where === "folder" ? "saved to your folder" : "saved to your Downloads folder";
      toast.ok(missingReceipts > 0 ? `Backup ${saved}. ${missingReceipts} receipt file(s) were missing on the server and could not be included.` : `Backup made and ${saved}.`);
    } catch (e) {
      const cancelled = e instanceof DOMException && e.name === "AbortError";
      toast.error(cancelled ? "The backup is on the server, but no folder was chosen, so nothing was saved to this PC." : e instanceof Error ? e.message : "Could not create the backup.");
    } finally {
      setMaking(false);
      load();
    }
  };

  const download = async (name: string) => {
    setDownloading(name);
    try { await api.downloadBackup(name); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not download."); } finally { setDownloading(""); }
  };

  const restore = async () => {
    if (!pick) return;
    const label = pick.file?.name ?? pick.name ?? "";
    const ok = await dialog.confirm({
      title: "Replace ALL data with this backup?",
      message: `Everything entered after ${label} was made will be gone from the system. A safety backup of the current data is saved first, and you can restore that one to undo this.`,
      confirmLabel: "Restore", danger: true, icon: "reopen",
    });
    if (!ok) return;
    setRestoring(true);
    try {
      const { result } = await api.restoreBackup({ password, file: pick.file, name: pick.name });
      setDone(result);
      setPick(null); setPassword(""); setConfirm("");
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The restore failed. Nothing was changed.");
    } finally {
      setRestoring(false);
    }
  };

  const ready = !!pick && password.length > 0 && confirm === "RESTORE" && !restoring;

  return (
    <div className="backups">
      <section className="settings-group">
        <h3 className="bk-h">Backups <small>{isAdmin ? "a full copy of the database, kept on the server" : "a copy of all sheets and receipts, without accounts"}</small></h3>
        <p className="muted small">Each backup is one .zip with the database (as JSON and as a readable SQL file) and every receipt photo or PDF. {isAdmin ? "Restoring puts back any receipt files the server is missing and never deletes any." : "Accounts and passwords are not included. An admin restores a backup when one is needed."}</p>
        {status && <BackupHealth status={status} />}
        {usage && (() => {
          const parts = [{ cls: "s-db", label: "Database", n: usage.database }, { cls: "s-rc", label: "Receipts", n: usage.receipts }, { cls: "s-bk", label: "Backups", n: usage.backups }];
          return (
            <div className="storage" data-testid="storage-usage">
              <p className="storage-total"><strong>Size on the server: {size(usage.total)}</strong></p>
              <div className="storage-bar" role="img" aria-label={`Size on the server ${size(usage.total)}: ${parts.map((p) => `${p.label} ${size(p.n)}`).join(", ")}`}>
                {parts.filter((p) => p.n > 0).map((p) => <span key={p.cls} className={p.cls} style={{ flex: `${p.n} 1 0` }} title={`${p.label} ${size(p.n)}`} />)}
              </div>
              <ul className="storage-key">{parts.map((p) => <li key={p.cls}><i className={p.cls} />{p.label} <span className="muted">{size(p.n)}</span></li>)}</ul>
            </div>
          );
        })()}
        <fieldset className="settings-group bk-choice">
          <label className={`layout-choice ${withReceipts ? "on" : ""}`}><input type="radio" name="bk-what" checked={withReceipts} onChange={() => choose(true)} /><span><strong>Everything</strong><small>database and every receipt photo</small></span></label>
          <label className={`layout-choice ${!withReceipts ? "on" : ""}`}><input type="radio" name="bk-what" checked={!withReceipts} onChange={() => choose(false)} /><span><strong>Database only</strong><small>smaller; no receipt photos</small></span></label>
        </fieldset>
        {due && <p className="banner" role="status">{last ? "The month-end backup on this PC is due." : "No backup has been saved on this PC yet."}</p>}
        <div className="open-row">
          <button onClick={() => void make()} disabled={making} aria-busy={making}>{making ? <Spinner /> : <Icon name="save" />}{making ? "Backing up…" : "Back up now"}</button>
          <span className="muted small">{last ? `Last saved on this PC: ${day(last)}. ` : ""}Saved on the server and in {canPickFolder() ? "a folder you choose on this PC (inside Documents, for example FinanceBackups). It is saved there by itself at the end of every month while the app is open." : "your Downloads folder."}</span>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {files === null ? (error ? null : <ListSkeleton rows={3} />) : files.length === 0 ? <p className="empty">No backups yet.</p> : (
          <ul className="bk-list">
            {files.map((f) => (
              <li key={f.name} className={pick?.name === f.name ? "on" : ""}>
                <span className="bk-main"><strong>{when(f.createdAt)}</strong><small className="muted">{KIND_LABEL[f.kind]}{f.scope === "no-accounts" ? " (no accounts)" : ""}{f.kind !== "pre-restore" && !f.withReceipts ? " (database only)" : ""} · {size(f.size)}</small></span>
                <button className="mini ghost dark" disabled={downloading === f.name} aria-busy={downloading === f.name} onClick={() => void download(f.name)}>{downloading === f.name ? <Spinner size={12} /> : <Icon name="download" />}Download</button>
                {isAdmin && <button className="mini ghost dark" onClick={() => { setPick({ name: f.name }); setDone(null); }}><Icon name="reopen" />Restore…</button>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {isAdmin && <section className="settings-group">
        <h3 className="bk-h">Restore <small>replaces every record with the backup's</small></h3>
        {done && (
          <div className="banner" role="status">
            <strong>Restored.</strong> {Object.entries(done.counts).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${TABLE_LABEL[k] ?? k}`).join(", ")}.
            {done.fromOlderVersion && <> This backup is from an older version of the system; anything added since then starts with its default value.</>}
            {done.restoredReceipts > 0 && <> {done.restoredReceipts} receipt file(s) were put back.</>}
            {done.missingReceipts > 0 && <> {done.missingReceipts} receipt record(s) still have no file: the backup did not hold them.</>}
            {" "}The undo copy is {done.safetyBackup}. Accounts and passwords were left as they are.
          </div>
        )}
        <div className="open-row">
          <input ref={input} type="file" accept=".zip,application/zip" hidden onChange={(e) => { const file = e.target.files?.[0]; if (file) { setPick({ file }); setDone(null); } e.target.value = ""; }} />
          <button className="ghost dark" onClick={() => input.current?.click()}><Icon name="upload" />Choose a backup file…</button>
          <span className="muted small">{pick ? `Selected: ${pick.file?.name ?? pick.name}` : "Or press Restore… beside a backup above."}</span>
        </div>
        {pick && (
          <div className="bk-confirm">
            <label className="field"><span>Your password</span><input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
            <label className="field"><span>Type RESTORE to confirm</span><input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" spellCheck={false} /></label>
            <div className="open-row">
              <button className="danger solid" disabled={!ready} aria-busy={restoring} onClick={() => void restore()}>{restoring ? <><Spinner />Restoring…</> : <><Icon name="reopen" />Restore this backup</>}</button>
              <button className="ghost dark" disabled={restoring} onClick={() => { setPick(null); setPassword(""); setConfirm(""); }}>Cancel</button>
            </div>
          </div>
        )}
      </section>}

      {isAdmin && <section className="settings-group">
        <h3 className="bk-h">Fresh start <small>clears every sheet so you can begin again</small></h3>
        <p className="muted small">Removes all sheets, expenses, sales, deposits, withdrawals and receipt records. Accounts, settings, the withdraw passcode, slip numbers, exports and the audit log stay. Receipt files are never deleted. A full backup is made first, and restoring it undoes the reset.</p>
        {resetDone && <div className="banner" role="status"><strong>Reset done.</strong> Cleared {resetDone.counts.sheets} sheet(s). The undo copy is {resetDone.backup}.</div>}
        {!resetOpen ? <div className="open-row"><button className="danger" onClick={() => { setResetOpen(true); setResetDone(null); }}><Icon name="x" />Reset the system…</button></div> : (
          <div className="bk-confirm">
            <label className="field"><span>Your password</span><input type="password" autoComplete="current-password" value={resetPw} onChange={(e) => setResetPw(e.target.value)} /></label>
            <label className="field"><span>Type RESET to confirm</span><input value={resetWord} onChange={(e) => setResetWord(e.target.value)} autoComplete="off" spellCheck={false} /></label>
            <div className="open-row">
              <button className="danger solid" disabled={!resetPw || resetWord !== "RESET" || resetting} aria-busy={resetting} onClick={() => void reset()}>{resetting ? <><Spinner />Resetting…</> : <><Icon name="x" />Clear everything</>}</button>
              <button className="ghost dark" disabled={resetting} onClick={() => { setResetOpen(false); setResetPw(""); setResetWord(""); }}>Cancel</button>
            </div>
          </div>
        )}
      </section>}
    </div>
  );
}
