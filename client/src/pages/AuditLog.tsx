import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { ACTION_LABEL } from "../lib/auditLabels";
import { auditSummary } from "../lib/auditSummary";
import { usePagedList } from "../hooks/usePagedList";
import { Pager } from "../Pager";
import { ListSkeleton } from "../Loader";
import { AuditFilters, EMPTY_FILTERS } from "../AuditFilters";
import { stampDay, stampFull, stampTime } from "../lib/stamp";
import type { AuditEntry, AuditFacets } from "../types";

/** The trail re-reads itself this often, so what an encoder does shows up here within a few seconds. */
const LIVE_MS = 5000;

/** Short, readable subject of an entry: the sheet it touched, or the part of the system. */
function Subject({ e }: { e: AuditEntry }) {
  if (e.entity === "Report") return <Link to={`/admin/reports/${e.entityId}`}>Sheet #{e.entityId}</Link>;
  return <>{e.entity === "SlipBatch" ? `Print run #${e.entityId}` : e.entity}</>;
}

/** The action, with its details written out in words behind an expander (the first line stays visible as a preview). */
function AuditWhat({ e }: { e: AuditEntry }) {
  const lines = auditSummary(e.action, e.detail);
  return (
    <>
      <strong>{ACTION_LABEL[e.action] ?? e.action}</strong>
      {lines.length > 0 && (
        <details className="audit-details">
          <summary>{lines[0]}</summary>
          {lines.slice(1).map((l, i) => <div className="audit-line" key={i}>{l}</div>)}
        </details>
      )}
    </>
  );
}

/** Admin-only, read-only trail of everything recorded. Drafts stay hidden, like everywhere else for admins. */
export function AuditLog() {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [facets, setFacets] = useState<AuditFacets | null>(null);
  useEffect(() => { api.auditFacets().then(setFacets).catch(() => undefined); }, []);

  const fetchPage = useCallback((offset: number, limit: number) => api.auditLog(filters, offset, limit), [filters]);
  const list = usePagedList(fetchPage, 20, LIVE_MS);

  return (
    <main className="page">
      <section className="card audit">
        <h2>Audit log</h2>
        <p className="muted small">Every change and sign-off, newest first, with the date and time it happened. Entries cannot be edited or deleted. {list.updatedAt && <span className="audit-live" title="This list refreshes by itself every few seconds"><i aria-hidden="true" />Live · updated {stampTime(new Date(list.updatedAt).toISOString())}</span>}</p>
        <AuditFilters filters={filters} onChange={setFilters} facets={facets} total={list.data?.total ?? null} />
        {list.error && <p className="form-error" role="alert">{list.error}</p>}
        {!list.data ? list.error ? null : <ListSkeleton /> : list.data.events.length === 0 ? <p className="muted">Nothing matches these filters.</p> : (
          <div className="audit-scroll">
            <table className="audit-table">
              <thead><tr><th>When</th><th>Who</th><th>What</th><th>Where</th></tr></thead>
              <tbody>
                {list.data.events.map((e) => (
                  <tr key={e.id}>
                    <td title={stampFull(e.at)}><strong>{stampDay(e.at)}</strong><small className="muted audit-time">{stampTime(e.at)}</small></td>
                    <td>{e.by}<small className="muted"> @{e.username}</small></td>
                    <td><AuditWhat e={e} /></td>
                    <td><Subject e={e} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={list.page} pageSize={list.pageSize} total={list.total} loading={list.loading} onPage={list.goToPage} onPageSize={list.setPageSize} label="Audit log pages" />
      </section>
    </main>
  );
}
