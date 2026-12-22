import { overdueBefore } from "./lib/overdue";
import { LIMIT_MS, retryingGet, timedFetch } from "./lib/http";
import { browserSave } from "./lib/pcCopy";
import type { FlowReport, AuditEvent, BatchDetail, DashboardData, BatchPage, ExpenseLine, IncomeLine, ReportDto, SavePayload, User, SettleInput, ReportPage, OwedPage, ReimbursementPage, PendingPage, SlipPage, ProofRef, BackupFile, BackupStatus, StorageUsage, RestoreResult, AuditEntry, AuditFacets, ExportEntry, FormPrintPage, DeviceSession } from "./types";

import type { SlipKind } from "./lib/slips";

/** The slip list endpoints take the kind as a short word. */
const kindParam = (k: SlipKind) => (k === "PUMASOK" ? "pumasok" : "cash");

const KEY = "finance.token";

// localStorage (like the Stocks Monitoring System): the session survives closing the browser, so the app
// can be reopened with no internet and the encoded sheet is still there. The token still expires on the
// server, and signing out removes it.
export const getToken = () => localStorage.getItem(KEY) ?? sessionStorage.getItem(KEY);
export const setToken = (t: string | null) => {
  sessionStorage.removeItem(KEY);
  if (t) localStorage.setItem(KEY, t);
  else localStorage.removeItem(KEY);
};

export class ApiError extends Error {
  constructor(message: string, public status: number, public problems: string[] = []) {
    super(message);
  }
}

/** The server gave no real answer (offline, down, restarting, too slow). Not the same as the server saying no. */
export class NetworkError extends ApiError {
  constructor(message = "Cannot reach the server. Check the connection.") {
    super(message, 0);
  }
}

const noAnswer = (e: unknown) => new NetworkError(e instanceof Error ? e.message : undefined);

/** Fetches a file made by the server (a PDF, a backup, an export) with the sign-in token. `fallback` is the message when the server gives none. */
async function fetchFile(path: string, fallback: string, body?: unknown): Promise<Blob> {
  const token = getToken();
  const headers = { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  try {
    const res = await timedFetch(`/api${path}`, body === undefined ? { headers } : { method: "POST", headers, body: JSON.stringify(body) }, LIMIT_MS.file);
    if (!res.ok) throw new ApiError(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? fallback, res.status);
    return await res.blob();
  } catch (e) {
    throw e instanceof ApiError ? e : noAnswer(e);
  }
}

// These copy, restore or clear everything, so they may rightly take minutes.
const isLong = (path: string, body: unknown) => body instanceof FormData || path === "/backups" || path === "/reset";

// How many requests are in flight, so the top progress bar can follow real network activity.
let pending = 0;
const watchers = new Set<(n: number) => void>();
export const onRequestActivity = (fn: (n: number) => void) => {
  watchers.add(fn);
  return () => { watchers.delete(fn); };
};
const track = (delta: number) => {
  pending = Math.max(0, pending + delta);
  watchers.forEach((fn) => fn(pending));
};

/** JSON by default; a FormData body (receipt uploads) is sent as multipart and the browser sets the boundary itself. */
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  track(1);
  try {
    return await send<T>(method, path, body);
  } finally {
    track(-1);
  }
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = getToken();
  let res: Response;
  try {
    const init: RequestInit = {
      method,
      headers: { ...(body !== undefined && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    };
    res = method === "GET" ? await retryingGet(`/api${path}`, init) : await timedFetch(`/api${path}`, init, isLong(path, body) ? LIMIT_MS.file : LIMIT_MS.write);
  } catch (e) {
    throw noAnswer(e);
  }
  const data = (await res.json().catch(() => null)) as { error?: string; problems?: string[] } | null;
  if (res.status === 503 || (!data && (res.ok || res.status === 502 || res.status === 504))) {
    // Busy, restarting (the proxy answers, not the app), or an answer cut off half way.
    throw new NetworkError(data?.error ?? "The server is restarting or busy. Try again in a moment.");
  }
  if (!res.ok) {
    // A 401 on anything but the login call means the session ended: let the app send the user to sign in.
    if (res.status === 401 && path !== "/auth/login") window.dispatchEvent(new Event("auth:expired"));
    throw new ApiError(data?.error ?? `Request failed (${res.status})`, res.status, data?.problems);
  }
  return data as T;
}

export const api = {
  login: (username: string, password: string) => request<{ token: string; user: User }>("POST", "/auth/login", { username, password }),
  sessions: () => request<{ sessions: DeviceSession[] }>("GET", "/auth/sessions"),
  revokeSession: (id: string) => request<{ ok: true }>("DELETE", `/auth/sessions/${encodeURIComponent(id)}`),
  revokeOtherSessions: () => request<{ signedOut: number }>("POST", "/auth/sessions/revoke-others"),
  serverLogout: () => request<{ ok: true }>("POST", "/auth/logout"),
  me: () => request<{ user: User }>("GET", "/auth/me"),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ token: string; user: User }>("POST", "/auth/change-password", { currentPassword, newPassword }),
  list: (o: { status?: string; q?: string; from?: string; to?: string; offset?: number; limit?: number } = {}) => {
    const q = new URLSearchParams();
    if (o.status) q.set("status", o.status);
    if (o.q) q.set("q", o.q);
    if (o.from) q.set("from", o.from);
    if (o.to) q.set("to", o.to);
    if (o.offset) q.set("offset", String(o.offset));
    if (o.limit) q.set("limit", String(o.limit));
    return request<ReportPage>("GET", `/reports${q.size ? `?${q}` : ""}`);
  },
  open: (date: string) => request<{ report: ReportDto; created: boolean }>("POST", "/reports", { date }),
  get: (id: number) => request<{ report: ReportDto }>("GET", `/reports/${id}`),
  removeEmpty: (id: number, withExpenses = false) => request<{ ok: true }>("DELETE", `/reports/${id}${withExpenses ? "?expenses=1" : ""}`),
  save: (id: number, p: SavePayload) => request<{ report: ReportDto }>("PUT", `/reports/${id}`, p),
  publish: (id: number) => request<{ report: ReportDto }>("POST", `/reports/${id}/publish`),
  approve: (id: number, received?: string) => request<{ report: ReportDto }>("POST", `/reports/${id}/approve`, received === undefined ? {} : { received }),
  sendBack: (id: number, reason: string) => request<{ report: ReportDto }>("POST", `/reports/${id}/return`, { reason }),
  reopen: (id: number, reason: string) => request<{ report: ReportDto }>("POST", `/reports/${id}/reopen`, { reason }),
  dashboard: (days: number) => request<DashboardData>("GET", `/dashboard?days=${days}&today=${new Date().toLocaleDateString("en-CA")}&overdueBefore=${overdueBefore()}`),
  pending: (offset = 0, limit = 10) => request<PendingPage>("GET", `/reports/pending/expenses?offset=${offset}&limit=${limit}&overdueBefore=${overdueBefore()}`),
  liquidated: (reportId: number, lineId: number, amount: string, note: string, remarks: string) =>
    request<{ liquidated: string; returnedExcess: string; balance: string }>("POST", `/reports/${reportId}/expenses/${lineId}/liquidated`, { amount, note, remarks }),
  settle: (reportId: number, lineId: number, input: SettleInput) => {
    const path = `/reports/${reportId}/expenses/${lineId}/settle`;
    if (!input.done) return request<{ line: ExpenseLine }>("POST", path, { done: false, reason: input.reason ?? "" });
    // Marking Done carries the receipt files, so it goes as a form.
    const form = new FormData();
    form.set("done", "true");
    form.set("returned", input.returned ?? "0");
    form.set("overspent", input.overspent ?? "0");
    form.set("note", input.note ?? "");
    form.set("slip", input.slip ?? "");
    form.set("remarks", input.remarks ?? "");
    for (const f of input.files ?? []) form.append("proofs", f);
    return request<{ line: ExpenseLine }>("POST", path, form);
  },
  incomeDone: (reportId: number, lineId: number, b: { amount: string; note: string }) => request<{ line: IncomeLine }>("POST", `/reports/${reportId}/incomes/${lineId}/done`, b),
  owed: () => request<OwedPage>("GET", "/reports/owed/expenses"),
  reimbursements: (status: string, q: string, from: string, to: string, offset = 0, limit = 10) => request<ReimbursementPage>("GET", `/reports/owed/history?status=${status}&q=${encodeURIComponent(q)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&offset=${offset}&limit=${limit}`),
  withdraw: (reportId: number, b: { amount: string; reason: string; passcode: string; expenseLineId?: number; source?: string; requestKey?: string }) => request<{ ok: true }>("POST", `/reports/${reportId}/withdrawals`, b),
  addCashIn: (reportId: number, b: { name: string; note: string; amount: string; passcode: string; requestKey?: string }) => request<{ ok: true }>("POST", `/reports/${reportId}/cash-ins`, b),
  voidWithdrawal: (reportId: number, id: number, b: { reason: string; passcode: string }) => request<{ ok: true }>("POST", `/reports/${reportId}/withdrawals/${id}/void`, b),
  notifyGet: () => request<{ email: string; smtp: boolean }>("GET", "/notify"),
  notifySet: (email: string) => request<{ email: string; smtp: boolean }>("PUT", "/notify", { email }),
  notifyTest: () => request<{ ok: true }>("POST", "/notify/test"),
  passcodeStatus: () => request<{ set: boolean }>("GET", "/passcode"),
  resetPasscode: (b: { newPasscode: string; password: string }) => request<{ set: true }>("POST", "/passcode/reset", b),
  setPasscode: (b: { newPasscode: string; currentPasscode?: string; password?: string }) => request<{ set: true }>("PUT", "/passcode", b),
  auditLog: (f: Record<string, string>, offset: number, limit: number) =>
    request<{ total: number; events: AuditEntry[] }>("GET", `/audit?${new URLSearchParams({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), offset: String(offset), limit: String(limit) })}`),
  auditFacets: () => request<AuditFacets>("GET", "/audit/facets"),
  flow: (from: string, to: string) => request<FlowReport>("GET", `/flow?from=${from}&to=${to}`),
  exportsList: (offset: number, limit: number) => request<{ total: number; exports: ExportEntry[] }>("GET", `/exports?offset=${offset}&limit=${limit}`),
  createExport: (o: { kind: string; from: string; to: string }) => request<{ export: ExportEntry }>("POST", "/exports", o),
  /** Fetches a stored export with the sign-in token (a plain link cannot send it). */
  downloadExport: async (e: { id: number; fileName: string }) => browserSave(await fetchFile(`/exports/${e.id}/download`, "Could not download that export."), e.fileName),
  /** The caller's published and approved sheets between two dates (a week or a month), for printing as one document. */
  sheetsInPeriod: (from: string, to: string) => request<{ reports: ReportDto[] }>("GET", `/reports/period?from=${from}&to=${to}`),
  /** A week or month of sheets as one PDF, kept in the Exports history. */
  exportPeriodPdf: (from: string, to: string, preparedBy: string) => fetchFile("/reports/period/pdf", "Could not export the PDF.", { from, to, preparedBy }),
  /** Builds the sheet as a PDF on the server, which also records the export in the history. */
  exportSheetPdf: (id: number, preparedBy: string) => fetchFile(`/reports/${id}/pdf`, "Could not export the PDF.", { preparedBy }),
  backups: () => request<{ backups: BackupFile[]; restoring: boolean; usage: StorageUsage; status: BackupStatus | null }>("GET", "/backups"),
  createBackup: (receipts = true) => request<{ backup: BackupFile & { receipts: number; missingReceipts: number } }>("POST", "/backups", { receipts }),
  /** Fetches a stored backup with the sign-in token (a plain link cannot send it). */
  fetchBackup: (name: string) => fetchFile(`/backups/${encodeURIComponent(name)}/download`, "Could not download that backup."),
  downloadBackup: async (name: string) => browserSave(await api.fetchBackup(name), name),
  /** Restores from a stored backup (name) or an uploaded file. Needs the admin password and the word RESTORE. */
  restoreBackup: (o: { password: string; file?: File; name?: string }) => {
    const form = new FormData();
    form.set("password", o.password);
    form.set("confirm", "RESTORE");
    if (o.name) form.set("name", o.name);
    if (o.file) form.set("file", o.file);
    return request<{ result: RestoreResult }>("POST", "/backups/restore", form);
  },
  /** Fresh start: clears sheets and their lines. Needs the admin password and the word RESET. */
  resetSystem: (password: string) => request<{ counts: Record<string, number>; backup: string }>("POST", "/reset", { password, confirm: "RESET" }),
  /** Attaches receipt photos/PDFs to one sales line (the line must already be saved). */
  attachIncomeProofs: (reportId: number, lineId: number, files: File[]) => {
    const form = new FormData();
    for (const f of files) form.append("proofs", f);
    return request<{ line: IncomeLine }>("POST", `/reports/${reportId}/incomes/${lineId}/proofs`, form);
  },
  /** Attaches receipt photos/PDFs picked on this computer to one saved expense or sales line. Returns the line's receipts. */
  uploadProofs: (reportId: number, kind: "expenses" | "incomes", lineId: number, files: File[]) => {
    const form = new FormData();
    for (const f of files) form.append("proofs", f);
    return request<{ proofs: ProofRef[] }>("POST", `/reports/${reportId}/${kind}/${lineId}/proofs`, form);
  },
  /** Makes the 15-minute link behind a QR code for one saved line. */
  captureLink: (reportId: number, kind: "expenses" | "incomes", lineId: number) =>
    request<{ token: string; expiresAt: string }>("POST", `/reports/${reportId}/${kind}/${lineId}/capture`),
  /** The receipts a line has right now (checked while a QR code is showing). */
  lineProofs: (reportId: number, kind: "expenses" | "incomes", lineId: number) =>
    request<{ proofs: ProofRef[] }>("GET", `/reports/${reportId}/${kind}/${lineId}/proofs`),
  /** Takes a receipt off a line. It is only hidden: the file and its record are kept. */
  removeProof: (reportId: number, kind: "expenses" | "incomes", lineId: number, proofId: number) =>
    request<{ proofs: ProofRef[] }>("DELETE", `/reports/${reportId}/${kind}/${lineId}/proofs/${proofId}`),
  slips: (status: "open" | "used" | "all", offset = 0, limit = 50, kind: SlipKind = "CASH_ADVANCE") => request<SlipPage>("GET", `/slips?status=${status}&offset=${offset}&limit=${limit}&kind=${kindParam(kind)}`),
  availableSlips: (kind: SlipKind = "CASH_ADVANCE") => request<{ ids: number[] }>("GET", `/slips/available?kind=${kindParam(kind)}`),
  formPrints: (offset = 0, limit = 10) => request<FormPrintPage>("GET", `/form-prints?offset=${offset}&limit=${limit}`),
  recordFormPrint: (copies: number) => request<{ id: number }>("POST", "/form-prints", { copies }),
  batches: (offset = 0, limit = 10, kind: SlipKind = "CASH_ADVANCE") => request<BatchPage>("GET", `/slips/batches?offset=${offset}&limit=${limit}&kind=${kindParam(kind)}`),
  batch: (id: number) => request<{ batch: BatchDetail }>("GET", `/slips/batches/${id}`),
  printBatch: (id: number, reason?: string) => request<{ printCount: number; used: number }>("POST", `/slips/batches/${id}/print`, reason ? { reason } : {}),
  createBatch: (count: number, kind: SlipKind = "CASH_ADVANCE") => request<{ batch: BatchDetail }>("POST", "/slips/batches", { count, kind }),
  audit: (id: number) => request<{ events: AuditEvent[] }>("GET", `/reports/${id}/audit`),
};

/** Fetches a receipt as a blob. The file is behind login, so it is requested with the token. */
export async function fetchProof(id: number): Promise<Blob> {
  const token = getToken();
  const res = await retryingGet(`/api/proofs/${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new Error(res.status === 404 ? "That receipt is not available." : "Could not open the receipt.");
  return res.blob();
}
