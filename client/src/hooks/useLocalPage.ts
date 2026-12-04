import { useEffect, useState } from "react";

/** True while the browser is printing, so every row is on paper and not just the visible page. */
function usePrinting() {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const on = () => setPrinting(true);
    const off = () => setPrinting(false);
    window.addEventListener("beforeprint", on);
    window.addEventListener("afterprint", off);
    return () => { window.removeEventListener("beforeprint", on); window.removeEventListener("afterprint", off); };
  }, []);
  return printing;
}

/** Paging for a list that is already in memory (the sheet's tables). `start`/`end` slice the rows; a row's real index is start + position. */
export function useLocalPage(total: number, initialSize = 10) {
  const printing = usePrinting();
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(initialSize);
  const pageSize = printing ? Math.max(1, total) : size;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const current = printing ? 1 : Math.min(page, pageCount);
  const start = (current - 1) * pageSize;
  return {
    page: current, pageSize: size, start, end: Math.min(total, start + pageSize),
    goToPage: setPage,
    setPageSize: (n: number) => { setSize(n); setPage(1); },
    /** Show the last page (after adding a row). */
    goLast: () => setPage(Number.MAX_SAFE_INTEGER),
  };
}
