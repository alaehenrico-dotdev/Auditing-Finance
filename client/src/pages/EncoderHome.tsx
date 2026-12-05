import { useCallback, useState } from "react";
import { Icon } from "../Icon";
import { useNavigate } from "react-router-dom";
import { NetworkError, api } from "../api";
import { useAuth } from "../auth";
import { recallList, rememberList } from "../lib/draftStore";
import type { ReportPage } from "../types";
import { usePagedList } from "../hooks/usePagedList";
import { Pager } from "../Pager";
import { PendingList } from "./PendingList";
import { SETTLE_ENABLED } from "../lib/features";
import { ReportTable } from "./ReportTable";

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function EncoderHome() {
  const nav = useNavigate();
  const [date, setDate] = useState(today);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const { user } = useAuth();
  const uid = user?.id ?? 0;

  // One page at a time. No connection: the same page as last seen on this device, so sheets can still be opened.
  const fetchPage = useCallback(async (offset: number, limit: number): Promise<ReportPage> => {
    const key = `sheets:${offset}:${limit}`;
    try {
      const r = await api.list({ offset, limit });
      rememberList(uid, key, r);
      setOffline(false);
      return r;
    } catch (err) {
      const last = err instanceof NetworkError ? recallList<ReportPage>(uid, key) : null;
      if (!last) throw err;
      setOffline(true);
      return last;
    }
  }, [uid]);
  const list = usePagedList(fetchPage, 10);
  const rows = list.data?.reports ?? null;

  const open = async () => {
    setBusy(true);
    setError("");
    try {
      const { report } = await api.open(date);
      nav(`/reports/${report.id}`);
    } catch (e) {
      // Offline: a sheet that already exists for that day can still be opened from this device.
      const have = e instanceof NetworkError ? rows?.find((r) => r.reportDate === date) : undefined;
      if (have) return nav(`/reports/${have.id}`);
      setError(e instanceof Error ? e.message : "Could not open the sheet.");
    } finally {
      setBusy(false);
    }
  };

  const needsAttention = list.data?.returned ?? [];

  return (
    <main className="page">
      <section className="card">
        <h2>Daily sheet</h2>
        <div className="open-row">
          <label className="field">
            <span>Date</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <button onClick={open} disabled={busy || !date}><Icon name="file" />Open / start sheet</button>
        </div>
        <p className="muted small">Opens the sheet for that day, or starts a new one if there isn't one yet.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        {offline && <p className="muted small">Offline: showing the last list kept on this device.</p>}
      </section>

      {needsAttention.length > 0 && (
        <div className="banner returned">
          {needsAttention.length} sheet(s) were returned by the admin and need fixing: {needsAttention.map((r) => r.reportDate).join(", ")}.
        </div>
      )}

      {SETTLE_ENABLED && <PendingList base="/reports" canSettle />}

      <section className="card">
        <h2>My sheets</h2>
        {list.error && <p className="form-error" role="alert">{list.error}</p>}
        {rows === null ? <p className="empty">{list.error ? "" : "Loading…"}</p> : <ReportTable rows={rows} base="/reports" />}
        <Pager page={list.page} pageSize={list.pageSize} total={list.total} loading={list.loading} onPage={list.goToPage} onPageSize={list.setPageSize} label="My sheets pages" />
      </section>
    </main>
  );
}
