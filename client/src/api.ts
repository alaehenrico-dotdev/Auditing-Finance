import type { AuditEvent, ExpenseLine, ReportDto, SavePayload, User, SettleInput, ReportPage, PendingPage } from "./types";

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

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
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
    request<{ user: User }>("POST", "/auth/change-password", { currentPassword, newPassword }),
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
  approve: (id: number) => request<{ report: ReportDto }>("POST", `/reports/${id}/approve`),
  sendBack: (id: number, reason: string) => request<{ report: ReportDto }>("POST", `/reports/${id}/return`, { reason }),
  reopen: (id: number, reason: string) => request<{ report: ReportDto }>("POST", `/reports/${id}/reopen`, { reason }),
  pending: (offset = 0, limit = 10) => request<PendingPage>("GET", `/reports/pending/expenses?offset=${offset}&limit=${limit}`),
  settle: (reportId: number, lineId: number, input: SettleInput) =>
    request<{ line: ExpenseLine }>("POST", `/reports/${reportId}/expenses/${lineId}/settle`, { reason: "", returned: "0", note: "", ...input }),
  audit: (id: number) => request<{ events: AuditEvent[] }>("GET", `/reports/${id}/audit`),
};
