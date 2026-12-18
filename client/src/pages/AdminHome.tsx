import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { formatPeso, toCents } from "../lib/money";
import { usePagedList } from "../hooks/usePagedList";
import { Pager } from "../Pager";
import { PendingList } from "./PendingList";
import { SETTLE_ENABLED } from "../lib/features";
import { ReportTable } from "./ReportTable";
import { ListSkeleton } from "../Loader";
import { NO_QUERY, SheetSearch, isSearching, type SheetQuery } from "../SheetSearch";

const FILTERS = [
  { key: "", label: "All" },
  { key: "PUBLISHED", label: "Waiting for approval" },
  { key: "APPROVED", label: "Approved" },
  { key: "RETURNED", label: "Returned" },
] as const;

export function AdminHome() {
  const [filter, setFilter] = useState<string>("PUBLISHED");
  const [query, setQuery] = useState<SheetQuery>(NO_QUERY);
  const [waiting, setWaiting] = useState<number | null>(null);

  const fetchPage = useCallback((offset: number, limit: number) => api.list({ status: filter || undefined, ...query, offset, limit }), [filter, query]);
  const list = usePagedList(fetchPage, 10);
  const rows = list.data?.reports ?? null;

  useEffect(() => {
    api.list({ status: "PUBLISHED", limit: 1 }).then((r) => setWaiting(r.total)).catch(() => setWaiting(null));
  }, []);

  const approvedTotal = toCents(list.data?.approvedRemit ?? "0");

  return (
    <main className="page">
      <section className="card stats">
        <div>
          <span className="muted small">Waiting for your approval</span>
          <strong className={waiting ? "stat-badge" : ""}>{waiting ?? "–"}</strong>
        </div>
        {filter === "APPROVED" && (
          <div>
            <span className="muted small">Money Remit in these approved sheets</span>
            <strong>₱ {formatPeso(approvedTotal)}</strong>
          </div>
        )}
      </section>

      {SETTLE_ENABLED && <PendingList base="/admin/reports" canSettle={false} />}

      <section className="card">
        <div className="tabs" role="tablist">
          {FILTERS.map((f) => (
            <button key={f.key} role="tab" aria-selected={filter === f.key} className={filter === f.key ? "on" : ""} onClick={() => setFilter(f.key)}>
              {f.label}
            </button>
          ))}
        </div>
        <SheetSearch value={query} onChange={setQuery} />
        {list.error && <p className="form-error" role="alert">{list.error}</p>}
        {rows === null ? list.error ? null : <ListSkeleton /> : rows.length === 0 && isSearching(query) ? <p className="empty">No sheets match your search.</p> : <ReportTable rows={rows} base="/admin/reports" showPreparer />}
        <Pager page={list.page} pageSize={list.pageSize} total={list.total} loading={list.loading} onPage={list.goToPage} onPageSize={list.setPageSize} label="Sheets pages" />
      </section>
    </main>
  );
}
