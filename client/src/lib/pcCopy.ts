const KEY = "finance.pcCopy.at";
const CHOICE = "finance.pcCopy.receipts";
const DB = "finance-pc-copy";

export const lastPcCopy = () => localStorage.getItem(KEY);
export function markPcCopy() {
  localStorage.setItem(KEY, new Date().toISOString());
  window.dispatchEvent(new Event("pc-copy"));
}

/** Everything (database and receipt photos) unless the person chose database only. */
export const copyWithReceipts = () => localStorage.getItem(CHOICE) !== "database";
export const setCopyWithReceipts = (all: boolean) => localStorage.setItem(CHOICE, all ? "all" : "database");

/** Midnight at the start of the most recent month-end day (the last day of a month) that has begun. */
export function lastMonthEnd(now: Date): Date {
  const thisMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return now >= thisMonth ? thisMonth : new Date(now.getFullYear(), now.getMonth(), 0);
}

/** A copy is due when none was saved on this PC since the latest month-end began. */
export function isPcCopyDue(now = Date.now()) {
  const t = Date.parse(lastPcCopy() ?? "");
  return Number.isNaN(t) || t < lastMonthEnd(new Date(now)).getTime();
}

/** Hands the browser a file to save in its Downloads folder (the fallback where folders cannot be picked). */
export function browserSave(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

type Folder = FileSystemDirectoryHandle & {
  queryPermission(o: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission(o: { mode: "readwrite" }): Promise<PermissionState>;
};
type Picker = (o: { id: string; mode: "readwrite"; startIn: "documents" }) => Promise<Folder>;

export const canPickFolder = () => "showDirectoryPicker" in window;

const store = <T,>(run: (s: IDBObjectStore) => IDBRequest<T>, mode: IDBTransactionMode) =>
  new Promise<T>((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore("kv");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const req = run(open.result.transaction("kv", mode).objectStore("kv"));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    };
  });

/** The remembered folder when it can be written to without asking; null when the browser would have to prompt. */
export async function silentFolder(): Promise<Folder | null> {
  const saved = await store<Folder | undefined>((s) => s.get("folder"), "readonly").catch(() => undefined);
  return saved && (await saved.queryPermission({ mode: "readwrite" })) === "granted" ? saved : null;
}

/** The remembered folder after asking the browser's permission, otherwise the person picks one (once). */
async function askFolder(): Promise<Folder> {
  const saved = await store<Folder | undefined>((s) => s.get("folder"), "readonly").catch(() => undefined);
  if (saved && (await saved.requestPermission({ mode: "readwrite" })) === "granted") return saved;
  const picked = await (window as unknown as { showDirectoryPicker: Picker }).showDirectoryPicker({ id: "finance-backups", mode: "readwrite", startIn: "documents" });
  await store((s) => s.put(picked, "folder"), "readwrite").catch(() => undefined);
  return picked;
}

async function write(dir: Folder, name: string, blob: Blob) {
  const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await out.write(blob);
  await out.close();
}

/** Writes the file into the chosen folder (asking the person when needed), or into Downloads when this browser cannot pick folders. */
export async function saveCopy(name: string, blob: Blob): Promise<"folder" | "downloads"> {
  if (!canPickFolder()) { browserSave(blob, name); return "downloads"; }
  await write(await askFolder(), name, blob);
  return "folder";
}

/** For the automatic month-end copy: writes only if the folder is already allowed. Returns false (nothing written) otherwise. */
export async function saveCopySilently(name: string, blob: Blob): Promise<boolean> {
  const dir = canPickFolder() ? await silentFolder() : null;
  if (!dir) return false;
  await write(dir, name, blob);
  return true;
}
