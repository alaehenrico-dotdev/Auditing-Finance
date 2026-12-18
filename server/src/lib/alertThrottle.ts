const lastSent = new Map<string, number>();

/** True the first time for a key and then not again until `gapMs` has passed, so a fault that repeats does not flood the inbox. */
export function shouldAlert(key: string, gapMs: number, now = Date.now()): boolean {
  const last = lastSent.get(key);
  if (last !== undefined && now - last < gapMs) return false;
  lastSent.set(key, now);
  return true;
}
