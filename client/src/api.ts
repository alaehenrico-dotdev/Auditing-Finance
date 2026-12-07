import { overdueBefore } from "./lib/overdue";
import type { AuditEvent, BatchDetail, DashboardData, BatchPage, ExpenseLine, IncomeLine, ReportDto, SavePayload, User, SettleInput, ReportPage, PendingPage, SlipPage, ProofRef } from "./types";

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

/** The server could not be reached at all (offline, server down). Not the same as the server saying no. */
export class NetworkError extends ApiError {
  constructor() {
    super("Cannot reach the server. Check the connection.", 0);
  }
}

/** JSON by default; a FormData body (receipt uploads) is sent as multipart and the browser sets the boundary itself. */
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { ...(body !== undefined && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch {
    throw new NetworkError();
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; problems?: string[] };
  if (!res.ok) {
    // A 401 on anything but the login call means the session ended: let the app send the user to sign in.
    if (res.status === 401 && path !== "/auth/login") window.dispatchEvent(new Event("auth:expired"));
    throw new ApiError(data.error ?? `Request failed (${res.status})`, res.status, data.problems);
  }
  return data as T;
}

export const api = {
  login: (username: string, password: string) => request<{ token: string; user: User }>("POST", "/auth/login", { username, password }),
  me: () => request<{ user: User }>("GET", "/auth/me"),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ token: string; user: User }>("POST", "/auth/change-password", { currentPassword, newPassword }),
  list: (o: { status?: string; offset?: number; limit?: number } = {}) => {
    const q = new URLSearchParams();
    if (o.status) q.set("status", o.status);
    if (o.offset) q.set("offset", String(o.offset));
    if (o.limit) q.set("limit", String(o.limit));
    return request<ReportPage>("GET", `/reports${q.size ? `?${q}` : ""}`);
  },
  open: (date: string) => request<{ report: ReportDto; created: boolean }>("POST", "/reports", { date }),
  get: (id: number) => request<{ report: ReportDto }>("GET", `/reports/${id}`),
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
    form.set("note", input.note ?? "");
    form.set("slip", input.slip ?? "");
    form.set("remarks", input.remarks ?? "");
    for (const f of input.files ?? []) form.append("proofs", f);
    return request<{ line: ExpenseLine }>("POST", path, form);
  },
  /** Attaches receipt photos/PDFs to one sales line (the line must already be saved). */
  attachIncomeProofs: (reportId: number, lineId: number, files: File[]) => {
    const form = new FormData();
    for (const f of files) form.append("proofs", f);
    return request<{ line: IncomeLine }>("POST", `/reports/${reportId}/incomes/${lineId}/proofs`, form);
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
  slips: (status: "open" | "used" | "all", offset = 0, limit = 50) => request<SlipPage>("GET", `/slips?status=${status}&offset=${offset}&limit=${limit}`),
  availableSlips: () => request<{ ids: number[] }>("GET", "/slips/available"),
  batches: (offset = 0, limit = 10) => request<BatchPage>("GET", `/slips/batches?offset=${offset}&limit=${limit}`),
  batch: (id: number) => request<{ batch: BatchDetail }>("GET", `/slips/batches/${id}`),
  createBatch: (count: number) => request<{ batch: BatchDetail }>("POST", "/slips/batches", { count }),
  audit: (id: number) => request<{ events: AuditEvent[] }>("GET", `/reports/${id}/audit`),
};

/** Fetches a receipt as a blob. The file is behind login, so it is requested with the token. */
export async function fetchProof(id: number): Promise<Blob> {
  const token = getToken();
  const res = await fetch(`/api/proofs/${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new Error(res.status === 404 ? "That receipt is not available." : "Could not open the receipt.");
  return res.blob();
}
