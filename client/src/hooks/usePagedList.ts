import { useCallback, useEffect, useRef, useState } from "react";

const REFRESH_MS = 30_000;

interface Paged {
  total: number;
}

/**
 * Numbered paging over an endpoint that takes (offset, limit) and answers with a `total`: the current page,
 * the rows-per-page choice and the data (the same hook the Stocks Monitoring System uses).
 *
 * `fetchPage` must be stable for the list being paged (wrap it in useCallback keyed on its filters); a new
 * one starts again from page 1. A page turn keeps the previous rows on screen until the new ones arrive
 * (`loading` is true in between) so the list does not flash empty.
 */
export function usePagedList<R extends Paged>(fetchPage: (offset: number, limit: number) => Promise<R>, initialPageSize: number, refreshMs = REFRESH_MS) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(initialPageSize);
  const [data, setData] = useState<R | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const hasData = useRef(false);
  hasData.current = data !== null;

  // A different list (new fetchPage) starts again from page 1, decided during render so no frame
  // shows the old list under the new filter.
  const [forFetcher, setForFetcher] = useState(() => fetchPage);
  if (forFetcher !== fetchPage) {
    setForFetcher(() => fetchPage);
    setPage(1);
    setData(null);
    setError(null);
    setLoading(true);
  }

  useEffect(() => {
    let cancelled = false;
    fetchPage((page - 1) * pageSize, pageSize)
      .then((result) => {
        if (cancelled) return;
        // Rows were removed while this page was open: land on the last page that exists.
        const lastPage = Math.max(1, Math.ceil(result.total / pageSize));
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setData(result);
        setUpdatedAt(Date.now());
        setError(null);
        setLoading(false);
      })
      .catch((e: unknown) => {
        // A quiet refresh that fails keeps the rows already on screen
        if (cancelled) return;
        setLoading(false);
        if (hasData.current) return;
        setError(e instanceof Error ? e.message : "Could not load this page.");
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchPage, page, pageSize, version]);

  // The other role works in the same data: re-read quietly on a timer and when the tab regains focus
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") setVersion((v) => v + 1); };
    const timer = window.setInterval(refresh, refreshMs);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [refreshMs]);

  const goToPage = useCallback((n: number) => { setLoading(true); setPage(n); }, []);
  const setPageSize = useCallback((n: number) => { setLoading(true); setPage(1); setPageSizeState(n); }, []);
  /** Re-reads the page on screen (after an action). */
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  return { data, error, loading, updatedAt, page, pageSize, total: data?.total ?? 0, goToPage, setPageSize, reload };
}
