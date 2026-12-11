import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { Icon } from "./Icon";
import { ListSkeleton } from "./Loader";
import { ACTION_LABEL } from "./lib/auditLabels";

interface Entry { id: number; sheetId: number; date: string; action: string; by: string; at: string; reason: string }

/** Every time the admin sent one of these sheets back, newest first, with the reason given. */
export function ReturnHistory({ sheets, base, onClose }: { sheets: { id: number; reportDate: string }[]; base: string; onClose: () => void }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    // One small request per returned sheet; the list is only the sheets still waiting on the encoder.
    Promise.all(sheets.map(async (s) => (await api.audit(s.id)).events
      .filter((e) => e.action === "RETURN" || e.action === "REOPEN")
      .map((e): Entry => ({ id: e.id, sheetId: s.id, date: s.reportDate, action: e.action, by: e.by, at: e.at, reason: typeof e.detail?.reason === "string" ? e.detail.reason : "" }))))
      .then((all) => setEntries(all.flat().sort((a, b) => b.at.localeCompare(a.at))))
      .catch(() => setFailed(true));
  }, [sheets]);

  return (
    <div className="drawer-back no-print" onClick={onClose}>
      <section className="card history drawer" role="dialog" aria-label="Return history" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head"><h2>Return history</h2><button className="ghost dark" onClick={onClose}><Icon name="x" />Close</button></div>
        {failed ? <p className="form-error" role="alert">Could not load the history.</p> : entries === null ? <ListSkeleton rows={3} /> : entries.length === 0 ? <p className="empty">Nothing returned.</p> : (
          <ol>
            {entries.map((e) => (
              <li key={e.id}>
                <strong>{ACTION_LABEL[e.action] ?? e.action}</strong> by {e.by}
                <span className="muted"> · {new Date(e.at).toLocaleString("en-PH")}</span>
                <div className="small"><Link to={`${base}/${e.sheetId}`}>Sheet {e.date}</Link></div>
                {e.reason && <div className="reason">“{e.reason}”</div>}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
