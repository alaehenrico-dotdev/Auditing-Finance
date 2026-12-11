import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { ACTION_LABEL } from "../lib/auditLabels";
import { auditSummary } from "../lib/auditSummary";
import { usePagedList } from "../hooks/usePagedList";
import { Pager } from "../Pager";
import { ListSkeleton } from "../Loader";
import type { AuditEntry, AuditFacets } from "../types";

const EMPTY = { userId: "", action: "", from: "", to: "" };
const when = (iso: string) => new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });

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
  const [filters, setFilters] = useState(EMPTY);
  const [facets, setFacets] = useState<AuditFacets | null>(null);
  useEffect(() => { api.auditFacets().then(setFacets).catch(() => undefined); }, []);

  const fetchPage = useCallback((offset: number, limit: number) => api.auditLog(filters, offset, limit), [filters]);
  const list = usePagedList(fetchPage, 20);
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setFilters((f) => ({ ...f, [k]: e.target.value }));

  return (
    <main className="page">
      <section className="card audit">
        <h2>Audit log</h2>
        <p className="muted small">Every change and sign-off, newest first. Entries cannot be edited or deleted.</p>
        <div className="audit-filters">
          <label>Who
            <select value={filters.userId} onChange={set("userId")}>
              <option value="">Everyone</option>
              {facets?.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
          <label>What
            <select value={filters.action} onChange={set("action")}>
              <option value="">Anything</option>
              {facets?.actions.map((a) => <option key={a} value={a}>{ACTION_LABEL[a] ?? a}</option>)}
            </select>
          </label>
          <label>From<input type="date" value={filters.from} max={filters.to || undefined} onChange={set("from")} /></label>
          <label>To<input type="date" value={filters.to} min={filters.from || undefined} onChange={set("to")} /></label>
          {(filters.userId || filters.action || filters.from || filters.to) && <button className="ghost" onClick={() => setFilters(EMPTY)}>Clear</button>}
        </div>
        {list.error && <p className="form-error" role="alert">{list.error}</p>}
        {!list.data ? list.error ? null : <ListSkeleton /> : list.data.events.length === 0 ? <p className="muted">Nothing matches these filters.</p> : (
          <div className="audit-scroll">
            <table className="audit-table">
              <thead><tr><th>When</th><th>Who</th><th>What</th><th>Where</th></tr></thead>
              <tbody>
                {list.data.events.map((e) => (
                  <tr key={e.id}>
                    <td>{when(e.at)}</td>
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
