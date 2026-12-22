/**
 * On-device copies that keep the encoder's work safe, in the same spirit as the Stocks Monitoring System:
 *
 *  - DRAFT: what is typed on a sheet and not yet confirmed by the server. Written on every keystroke,
 *    removed once the server has accepted it. Survives closing the tab, a crash, a power cut, or no internet.
 *  - COPY: the last version of a sheet (and of the lists) the server sent, so a sheet can still be opened
 *    with no connection.
 *
 * Everything is keyed by the signed-in user, so one person never sees or restores another's work, and a
 * draft is deliberately kept when someone signs out (signing back in restores it).
 */
import type { ReportDto, SavePayload } from "../types";

const DRAFT = "finance.draft:";
const COPY = "finance.copy:";
const CACHE = "finance.cache:";
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

export interface Draft {
  payload: SavePayload;
  /** The server's `updatedAt` this draft was made on top of: tells us if the sheet moved on meanwhile. */
  base: string;
  /** When it was last typed (ms). */
  at: number;
}

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the sheet still works, it just is not backed up on this device.
  }
}

const remove = (key: string) => {
  try {
    localStorage.removeItem(key);
  } catch {
    /* nothing to do */
  }
};

export const saveDraft = (uid: number, reportId: number, payload: SavePayload, base: string) =>
  write(`${DRAFT}${uid}:${reportId}`, { payload, base, at: Date.now() } satisfies Draft);

export function loadDraft(uid: number, reportId: number): Draft | null {
  const d = read<Draft>(`${DRAFT}${uid}:${reportId}`);
  if (!d || !d.payload) return null;
  if (Date.now() - d.at > MAX_AGE_MS) {
    remove(`${DRAFT}${uid}:${reportId}`);
    return null;
  }
  return d;
}

export const clearDraft = (uid: number, reportId: number) => remove(`${DRAFT}${uid}:${reportId}`);

export const rememberReport = (uid: number, report: ReportDto) => write(`${COPY}${uid}:${report.id}`, { report, at: Date.now() });

export const recallReport = (uid: number, reportId: number): ReportDto | null =>
  read<{ report: ReportDto }>(`${COPY}${uid}:${reportId}`)?.report ?? null;

/** Remember the last good answer of a list endpoint. */
export const rememberList = (uid: number, name: string, value: unknown) => write(`${CACHE}${uid}:${name}`, { value, at: Date.now() });

export const recallList = <T,>(uid: number, name: string): T | null => read<{ value: T }>(`${CACHE}${uid}:${name}`)?.value ?? null;

/** On sign-out: the sheets and lists kept for offline use go, so the next person at this computer cannot read them. Unsaved drafts stay. */
export function forgetCopies(): void {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(COPY) || k.startsWith(CACHE)) localStorage.removeItem(k);
  } catch {
    /* ignore */
  }
}

/** Drop copies nobody has touched for two weeks, so storage does not grow forever. */
export function pruneOldCopies(): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (!k || !(k.startsWith(DRAFT) || k.startsWith(COPY) || k.startsWith(CACHE))) continue;
      const at = (JSON.parse(localStorage.getItem(k) ?? "null") as { at?: number } | null)?.at ?? 0;
      if (Date.now() - at > MAX_AGE_MS) localStorage.removeItem(k);
    }
  } catch {
    /* ignore */
  }
}
