import { Icon } from "./Icon";
import { ACTION_LABEL } from "./lib/auditLabels";
import type { AuditFacets } from "./types";

export const EMPTY_FILTERS = { userId: "", action: "", from: "", to: "" };
export type AuditFilterValues = typeof EMPTY_FILTERS;

const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toLocaleDateString("en-CA");
};
const PRESETS = [
  { label: "Today", span: 0 },
  { label: "7 days", span: 6 },
  { label: "30 days", span: 29 },
];
const shown = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString("en-PH", { dateStyle: "medium" });

/** Who / what / when filters for the audit trail, with removable chips and the result count once any is set. */
export function AuditFilters({ filters, onChange, facets, total }: {
  filters: AuditFilterValues;
  onChange: (next: AuditFilterValues) => void;
  facets: AuditFacets | null;
  /** Entries matching right now; null while loading. */
  total: number | null;
}) {
  const set = (patch: Partial<AuditFilterValues>) => onChange({ ...filters, ...patch });
  const chips = [
    filters.userId && { key: "userId", text: `Who: ${facets?.users.find((u) => String(u.id) === filters.userId)?.name ?? filters.userId}` },
    filters.action && { key: "action", text: `What: ${ACTION_LABEL[filters.action] ?? filters.action}` },
    filters.from && { key: "from", text: `From ${shown(filters.from)}` },
    filters.to && { key: "to", text: `To ${shown(filters.to)}` },
  ].filter((c): c is { key: keyof AuditFilterValues; text: string } => !!c);

  return (
    <div className="af">
      <div className="af-grid">
        <label className="af-field">
          <span>Who</span>
          <select value={filters.userId} onChange={(e) => set({ userId: e.target.value })}>
            <option value="">Everyone</option>
            {facets?.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </label>
        <label className="af-field">
          <span>What</span>
          <select value={filters.action} onChange={(e) => set({ action: e.target.value })}>
            <option value="">Anything</option>
            {facets?.actions.map((a) => <option key={a} value={a}>{ACTION_LABEL[a] ?? a}</option>)}
          </select>
        </label>
        <div className="af-field af-when" role="group" aria-label="Date range">
          <span>When</span>
          <div className="af-when-row">
            <div className="af-seg">
              {PRESETS.map((p) => {
                const active = filters.from === daysAgo(p.span) && filters.to === daysAgo(0);
                return (
                  <button key={p.label} type="button" aria-pressed={active} className={active ? "on" : ""}
                    onClick={() => set(active ? { from: "", to: "" } : { from: daysAgo(p.span), to: daysAgo(0) })}>{p.label}</button>
                );
              })}
            </div>
            <div className="af-range">
              <input type="date" aria-label="From date" value={filters.from} max={filters.to || undefined} onChange={(e) => set({ from: e.target.value })} />
              <i aria-hidden="true">to</i>
              <input type="date" aria-label="To date" value={filters.to} min={filters.from || undefined} onChange={(e) => set({ to: e.target.value })} />
            </div>
          </div>
        </div>
      </div>

      {chips.length > 0 && (
        <div className="af-active">
          <ul aria-label="Active filters">
            {chips.map((c) => (
              <li key={c.key}>
                {c.text}
                <button type="button" aria-label={`Remove filter: ${c.text}`} onClick={() => set({ [c.key]: "" })}><Icon name="x" size={12} /></button>
              </li>
            ))}
          </ul>
          <span className="af-count" aria-live="polite">{total === null ? "" : `${total.toLocaleString("en-PH")} ${total === 1 ? "entry" : "entries"}`}</span>
          <button type="button" className="af-clear" onClick={() => onChange(EMPTY_FILTERS)}>Clear all</button>
        </div>
      )}
    </div>
  );
}
