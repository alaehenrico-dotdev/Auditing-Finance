import { afterEach, describe, expect, it, vi } from "vitest";
import { UnreachableError, newRequestKey, retryingGet, timedFetch } from "./http";

const answer = (status: number) => new Response("{}", { status });
const online = (onLine: boolean) => vi.stubGlobal("navigator", { onLine });
afterEach(() => vi.unstubAllGlobals());

describe("timedFetch", () => {
  it("stops waiting when the server never answers", async () => {
    vi.stubGlobal("fetch", (_u: string, i: RequestInit) => new Promise((_ok, no) => i.signal!.addEventListener("abort", () => no(new Error("aborted")))));
    await expect(timedFetch("/x", {}, 10)).rejects.toThrow("too long");
  });
});

describe("retryingGet", () => {
  it("tries again while the server restarts", async () => {
    online(true);
    const fetch = vi.fn().mockRejectedValueOnce(new Error("refused")).mockResolvedValueOnce(answer(502)).mockResolvedValue(answer(200));
    vi.stubGlobal("fetch", fetch);
    expect((await retryingGet("/x", {}, 1000, [1, 1])).status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
  it("does not repeat a refusal", async () => {
    online(true);
    const fetch = vi.fn().mockResolvedValue(answer(403));
    vi.stubGlobal("fetch", fetch);
    expect((await retryingGet("/x", {}, 1000, [1, 1])).status).toBe(403);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("gives up at once when offline", async () => {
    online(false);
    const fetch = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", fetch);
    await expect(retryingGet("/x", {}, 1000, [1, 1])).rejects.toBeInstanceOf(UnreachableError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

it("makes a new key each time, in the form the server accepts", () => {
  expect(newRequestKey()).toMatch(/^[a-f0-9]{32}$/);
  expect(newRequestKey()).not.toBe(newRequestKey());
});
