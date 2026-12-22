import { useCallback, useEffect, useRef, useState } from "react";

/** The browser's own online/offline flag. Whether the server answered is learned from the save itself. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return online;
}

export type SaveState = "saved" | "saving" | "offline" | "error";
export interface RunResult { ok: boolean; /** The server could not be reached (as opposed to refusing). */ offline?: boolean; message?: string }

const RETRY_MS = 15_000;

/**
 * Saves automatically a moment after the person stops typing.
 *  - One save at a time; if more is typed meanwhile, a follow-up save runs after it.
 *  - No connection: waits, retries every 15s and the moment the browser says it is back online.
 *  - The server refusing (e.g. a rule) is shown, not retried until something changes.
 * `snapshot` changes on every edit; `dirty` says there is something the server has not confirmed.
 */
export function useAutosave({ enabled, dirty, snapshot, run, delay = 1200 }: {
  enabled: boolean;
  dirty: boolean;
  snapshot: string;
  run: () => Promise<RunResult>;
  delay?: number;
}) {
  const online = useOnline();
  const [state, setState] = useState<SaveState>("saved");
  const [message, setMessage] = useState("");
  const [tick, setTick] = useState(0);
  const inflight = useRef<Promise<RunResult> | null>(null);
  const runRef = useRef(run);
  runRef.current = run;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  const attempt = useCallback(async (): Promise<RunResult> => {
    if (inflight.current) return inflight.current;
    setState("saving");
    const p = runRef.current().catch((e): RunResult => ({ ok: false, message: e instanceof Error ? e.message : "Could not save." }));
    inflight.current = p;
    const r = await p;
    inflight.current = null;
    if (r.ok) {
      setState("saved");
      setMessage("");
      setTick((t) => t + 1); // re-check: more may have been typed while this save was running
    } else if (r.offline) {
      setState("offline");
    } else {
      setState("error");
      setMessage(r.message ?? "Could not save.");
    }
    return r;
  }, []);

  useEffect(() => {
    if (!enabled || !dirty) return;
    if (!online) {
      setState("offline");
      return;
    }
    let retry: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      void attempt().then((r) => {
        if (!r.ok && r.offline) retry = setTimeout(() => setTick((t) => t + 1), RETRY_MS);
      });
    }, delay);
    return () => {
      clearTimeout(timer);
      if (retry) clearTimeout(retry);
    };
  }, [enabled, dirty, snapshot, online, tick, attempt, delay]);

  /** Save right now (before publishing, say). Resolves true when nothing is left unsaved. */
  const flush = useCallback(async (): Promise<boolean> => {
    for (let i = 0; i < 3; i++) {
      if (!dirtyRef.current) return true;
      const r = await attempt();
      if (!r.ok) return false;
      await new Promise((res) => setTimeout(res, 0)); // let the saved state land before re-checking
    }
    return !dirtyRef.current;
  }, [attempt]);

  return { state, message, flush, online };
}
