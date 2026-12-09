import { useEffect, useState } from "react";
import { onRequestActivity } from "./api";

/** Small ring that inherits the text colour. Use inside a button while its action runs. */
export function Spinner({ size = 16 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} role="presentation" aria-hidden="true" />;
}

/** Centered loader for a whole page or screen. */
export function PageLoader({ label = "Loading" }: { label?: string }) {
  return (
    <div className="page-loader" role="status" aria-live="polite">
      <Spinner size={30} />
      <span>{label}…</span>
    </div>
  );
}

/** Placeholder cards shaped like the list rows they stand in for, so the page does not jump when data arrives. */
export function ListSkeleton({ rows = 4, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div className="skel-list" role="status" aria-live="polite" aria-label={`${label}…`}>
      {Array.from({ length: rows }, (_, i) => (
        <div className="skel-row" key={i} style={{ animationDelay: `${i * 90}ms` }}>
          <i className="skel w-22" />
          <i className="skel w-12" />
          <i className="skel w-16" />
          <i className="skel w-14 push" />
        </div>
      ))}
    </div>
  );
}

/** Placeholder for the dashboard tiles and panels. */
export function DashSkeleton() {
  return (
    <div className="skel-dash" role="status" aria-live="polite" aria-label="Loading…">
      <div className="skel-tiles">
        {Array.from({ length: 5 }, (_, i) => <i className="skel skel-tile" key={i} style={{ animationDelay: `${i * 80}ms` }} />)}
      </div>
      <div className="skel-panels">
        <i className="skel skel-panel" />
        <i className="skel skel-panel" />
      </div>
    </div>
  );
}

/**
 * Thin bar under the top of the window that follows real network activity. It only appears when a request has
 * taken longer than a moment, so quick autosaves do not make it flicker.
 */
export function TopProgress() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let timer = 0;
    const off = onRequestActivity((pending) => {
      window.clearTimeout(timer);
      if (pending > 0) timer = window.setTimeout(() => setOn(true), 350);
      else setOn(false);
    });
    return () => { window.clearTimeout(timer); off(); };
  }, []);
  return <div className={`top-progress ${on ? "on" : ""}`} aria-hidden="true"><i /></div>;
}
