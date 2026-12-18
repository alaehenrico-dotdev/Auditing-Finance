import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { OwedLine } from "../types";

/** The expenses where someone spent more than they were given and is not paid back yet. Loaded only when `enabled`. */
export function useOwed(enabled: boolean) {
  const [lines, setLines] = useState<OwedLine[]>([]);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    api.owed().then((r) => live && setLines(r.lines)).catch(() => live && setLines([]));
    return () => { live = false; };
  }, [enabled, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { lines, reload };
}
