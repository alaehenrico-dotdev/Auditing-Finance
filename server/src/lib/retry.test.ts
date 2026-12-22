import { describe, expect, it, vi } from "vitest";
import { withRetry } from "./retry.js";

describe("withRetry", () => {
  it("tries again until it works", async () => {
    const fn = vi.fn().mockRejectedValueOnce(new Error("a")).mockRejectedValueOnce(new Error("b")).mockResolvedValue("sent");
    await expect(withRetry(fn, [1, 2])).resolves.toBe("sent");
    expect(fn).toHaveBeenCalledTimes(3);
  });
  it("gives up after the last wait", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("down"));
    await expect(withRetry(fn, [1, 2])).rejects.toThrow("down");
    expect(fn).toHaveBeenCalledTimes(3);
  });
  it("does not repeat a failure that will not pass", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("no such address"));
    await expect(withRetry(fn, [1, 2], () => false)).rejects.toThrow("no such address");
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
