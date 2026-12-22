/** Runs `fn`, trying again after each wait in `waitsMs` while `again` says the failure may pass. The last failure is thrown. */
export async function withRetry<T>(fn: () => Promise<T>, waitsMs: number[], again: (e: unknown) => boolean = () => true): Promise<T> {
  for (const wait of waitsMs) {
    try {
      return await fn();
    } catch (e) {
      if (!again(e)) throw e;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  return fn();
}
