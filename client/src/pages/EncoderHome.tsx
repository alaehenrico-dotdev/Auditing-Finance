import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { NetworkError, api } from "../api";
import { useAuth } from "../auth";
import { recallList, rememberList } from "../lib/draftStore";
import type { ReportPage, ReportSummary } from "../types";
import { usePagedList } from "../hooks/usePagedList";
import { Pager } from "../Pager";
import { PendingList } from "./PendingList";
import { SETTLE_ENABLED } from "../lib/features";
import { ReportTable, longDate } from "./ReportTable";
import { BgIcon, Icon } from "../Icon";
import { ListSkeleton, Spinner } from "../Loader";
import { CalendarPopover } from "../CalendarPopover";
import { ReturnHistory } from "../ReturnHistory";
import { NO_QUERY, SheetSearch, isSearching, type SheetQuery } from "../SheetSearch";
import { useDialog } from "../Dialogs";

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const STATUS_FILTERS = [["", "All"], ["DRAFT", "Draft"], ["RETURNED", "Returned"], ["PUBLISHED", "Submitted"], ["APPROVED", "Approved"]] as const;

export function EncoderHome() {
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState<SheetQuery>(NO_QUERY);
  const nav = useNavigate();
  const [date, setDate] = useState(today);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [showReturns, setShowReturns] = useState(false);
  const [picking, setPicking] = useState(false);
  const { user } = useAuth();
  const dialog = useDialog();
  const uid = user?.id ?? 0;

  // One page at a time. No connection: the same page as last seen on this device, so sheets can still be opened.
  const fetchPage = useCallback(async (offset: number, limit: number): Promise<ReportPage> => {
    const key = `sheets:${status}:${offset}:${limit}`;
    // Only the plain list is kept for offline use; a search is not.
    const keep = !isSearching(query);
    try {
      const r = await api.list({ status: status || undefined, ...query, offset, limit });
      if (keep) rememberList(uid, key, r);
      setOffline(false);
      return r;
    } catch (err) {
      const last = keep && err instanceof NetworkError ? recallList<ReportPage>(uid, key) : null;
      if (!last) throw err;
      setOffline(true);
      return last;
    }
  }, [uid, status, query]);
  const list = usePagedList(fetchPage, 10);
  const rows = list.data?.reports ?? null;

  const open = async () => {
    const existing = rows?.find((r) => r.reportDate === date);
    const ok = await dialog.confirm({
      title: existing ? "Open this sheet?" : "Start a sheet for this date?",
      message: `${longDate(date)}${existing ? ". It already exists and will be opened." : ". A new sheet will be created for this day."}`,
      confirmLabel: existing ? "Open sheet" : "Create sheet", icon: "open",
    });
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      const { report } = await api.open(date);
      void nav(`/reports/${report.id}`);
    } catch (e) {
      // Offline: a sheet that already exists for that day can still be opened from this device.
      const have = e instanceof NetworkError ? rows?.find((r) => r.reportDate === date) : undefined;
      if (have) return nav(`/reports/${have.id}`);
      setError(e instanceof Error ? e.message : "Could not open the sheet.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (r: ReportSummary) => {
    const hasExpenses = Number(r.totals.totalGastos) > 0;
    const ok = await dialog.confirm({
      title: "Remove this draft?",
      message: hasExpenses
        ? `${longDate(r.reportDate)}. Its expenses and their receipt photos will be deleted and the slips freed. The removal is kept in the audit trail.`
        : `${longDate(r.reportDate)}. Only a draft with nothing on it can be removed. The removal is kept in the audit trail.`,
      confirmLabel: "Remove", icon: "x",
    });
    if (!ok) return;
    setError("");
    try {
      await api.removeEmpty(r.id, hasExpenses);
      list.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove the sheet.");
    }
  };

  const needsAttention = list.data?.returned ?? [];

  return (
    <main className="page">
      <section className="daily" aria-label="Daily sheet">
        <div className="daily-bar">
          <div className="daily-pick" onMouseEnter={() => setPicking(true)}>
            <label onClick={() => setPicking(true)}>
              <Icon name="calendar" size={22} />
              <span>{date ? longDate(date) : "Select a date"}</span>
              <input type="date" value={date} aria-label="Date" onChange={(e) => setDate(e.target.value)} />
            </label>
            {picking && <CalendarPopover value={date} onPick={(d) => { setDate(d); setPicking(false); }} onClose={() => setPicking(false)} />}
          </div>
          <button onClick={open} disabled={busy || !date} aria-busy={busy}><BgIcon name="open" size={46} />{busy && <Spinner />}Open Sheet</button>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {offline && <p className="muted small">Offline: showing the last list kept on this device.</p>}
      </section>

      {SETTLE_ENABLED && <PendingList base="/reports" canSettle />}

      {showReturns && <ReturnHistory sheets={needsAttention} base="/reports" onClose={() => setShowReturns(false)} />}
      <div className="sheets-stack">
      {needsAttention.length > 0 && (
        <div className="banner returned tab" role="status">
          <span>{needsAttention.length} sheet(s) were returned by the admin and need fixing: {needsAttention.map((r) => r.reportDate).join(", ")}.</span>
          <button className="ghost dark" onClick={() => setShowReturns(true)}><Icon name="history" />Return history</button>
        </div>
      )}
      <section className={`card ${needsAttention.length > 0 ? "has-tab" : ""}`}>
        <div className="card-head">
          <h2>My sheets</h2>
          <div className="sheet-filters" role="group" aria-label="Filter sheets by status">
            {STATUS_FILTERS.map(([id, label]) => <button key={id} type="button" className={`hist-chip ${status === id ? "on" : ""}`} aria-pressed={status === id} onClick={() => setStatus(id)}>{label}</button>)}
          </div>
        </div>
        <SheetSearch value={query} onChange={setQuery} />
        {list.error && <p className="form-error" role="alert">{list.error}</p>}
        {rows === null ? list.error ? null : <ListSkeleton /> : rows.length === 0 && isSearching(query) ? <p className="empty">No sheets match your search.</p> : rows.length === 0 && status ? <p className="empty">No {status.toLowerCase()} sheets.</p> : <ReportTable rows={rows} base="/reports" onRemove={(r) => void remove(r)} />}
        <Pager page={list.page} pageSize={list.pageSize} total={list.total} loading={list.loading} onPage={list.goToPage} onPageSize={list.setPageSize} label="My sheets pages" />
      </section>
      </div>
    </main>
  );
}
