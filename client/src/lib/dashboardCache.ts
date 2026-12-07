import { api } from "../api";
import type { DashboardData } from "../types";

/** Last dashboard seen per range, so coming back to the page shows it at once while a fresh copy loads. */
const seen = new Map<number, DashboardData>();

export const cachedDashboard = (days: number) => seen.get(days) ?? null;

export function loadDashboard(days: number): Promise<DashboardData> {
  return api.dashboard(days).then((r) => { seen.set(days, r); return r; });
}
