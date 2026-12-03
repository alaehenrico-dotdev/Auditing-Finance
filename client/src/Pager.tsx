const PAGE_SIZES = [10, 20, 50, 100] as const;

/**
 * "21–30 of 160 · Rows: [10] · « ‹ 3 / 16 ›" (same look as the Stocks Monitoring System).
 * Hidden when everything fits on the smallest page size, since there is nothing to page.
 */
export function Pager({ page, pageSize, total, onPage, onPageSize, loading = false, label = "Pagination" }: {
  /** 1-based. */
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  onPageSize?: (size: number) => void;
  /** A page is being fetched: the controls are held. */
  loading?: boolean;
  label?: string;
}) {
  if (total <= Math.min(...PAGE_SIZES)) return null;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(page, pageCount);
  const from = (current - 1) * pageSize + 1;
  const to = Math.min(current * pageSize, total);
  const atStart = current <= 1;
  const atEnd = current >= pageCount;

  return (
    <nav aria-label={label} className="pager no-print">
      <span aria-live="polite"><strong>{from.toLocaleString()}–{to.toLocaleString()}</strong> of <strong>{total.toLocaleString()}</strong></span>
      {onPageSize && (
        <label className="pager-rows">
          <span>Rows:</span>
          <select aria-label="Rows per page" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
            {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      )}
      <span className="pager-steps">
        <button type="button" className="pager-btn" aria-label="First page" disabled={atStart || loading} onClick={() => onPage(1)}>«</button>
        <button type="button" className="pager-btn" aria-label="Previous page" disabled={atStart || loading} onClick={() => onPage(current - 1)}>‹</button>
        <span className="pager-pos"><strong>{current}</strong> / {pageCount.toLocaleString()}</span>
        <button type="button" className="pager-btn" aria-label="Next page" disabled={atEnd || loading} onClick={() => onPage(current + 1)}>›</button>
      </span>
    </nav>
  );
}
