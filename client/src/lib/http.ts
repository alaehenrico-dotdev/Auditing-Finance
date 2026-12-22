/** The server could not be reached or did not answer in time. Status 0: not the same as the server saying no. */
export class UnreachableError extends Error {}

export const LIMIT_MS = { read: 30_000, write: 60_000, file: 10 * 60_000 };
const RETRY_WAITS_MS = [500, 1500];
// The proxy's answers while the server restarts (a deploy), and the server's own "busy".
const isRestarting = (status: number) => status === 502 || status === 503 || status === 504;

/** fetch with a time limit, so a stuck connection never leaves the screen waiting forever. The limit covers reading the body too. */
export async function timedFetch(url: string, init: RequestInit, limitMs: number): Promise<Response> {
  const stop = new AbortController();
  setTimeout(() => stop.abort(), limitMs);
  try {
    return await fetch(url, { ...init, signal: stop.signal });
  } catch {
    throw new UnreachableError(stop.signal.aborted ? "The server took too long to answer. Try again." : "Cannot reach the server. Check the connection.");
  }
}

/** Reading is safe to repeat, so a dropped connection or a restart is tried again, waiting longer each time. Nothing that changes data goes through here. */
export async function retryingGet(url: string, init: RequestInit, limitMs = LIMIT_MS.read, waits = RETRY_WAITS_MS): Promise<Response> {
  const giveUpAt = Date.now() + limitMs;
  for (const wait of waits) {
    try {
      const res = await timedFetch(url, init, limitMs);
      if (!isRestarting(res.status)) return res;
    } catch (e) {
      // Offline, or the whole time limit was used: the saved copy is more use than another wait.
      if (!navigator.onLine || Date.now() >= giveUpAt) throw e;
    }
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  return timedFetch(url, init, limitMs);
}

/** Identifies one withdrawal or deposit, so sending it again after a lost reply is not recorded twice. randomUUID needs https; this does not. */
export const newRequestKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
