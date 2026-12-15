import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api";
import type { SlipKind } from "../lib/slips";

export interface AvailableSlips {
  /** Unused slip numbers, lowest first. */
  list: number[];
  set: ReadonlySet<number>;
  /** Asks the server again (slips may have been generated or freed since the sheet was opened). */
  refresh: () => void;
}

/**
 * The unused slips, fetched once and kept in memory so typing can match instantly. `null` while loading or when it
 * could not be loaded (offline); callers then claim nothing and the server checks the slip when it matters.
 * Call `reload()` after a slip is used or freed.
 */
export function useAvailableSlips(enabled = true, kind: SlipKind = "CASH_ADVANCE") {
  const [ids, setIds] = useState<number[] | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    api.availableSlips(kind).then((r) => live && setIds(r.ids)).catch(() => live && setIds(null));
    return () => { live = false; };
  }, [enabled, version, kind]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const available = useMemo<AvailableSlips | null>(() => (ids ? { list: ids, set: new Set(ids), refresh: reload } : null), [ids, reload]);
  return { available, reload };
}
