import { describe, expect, it, vi } from "vitest";

vi.mock("./mailer.js", () => ({ sendAlert: vi.fn() }));
import { safePath } from "./systemAlerts.js";

describe("safePath", () => {
  it("leaves the phone link's key out of an alert email", () => {
    expect(safePath("/api/capture/Abc_123-secret")).toBe("/api/capture/…");
    expect(safePath("/api/reports/5/publish")).toBe("/api/reports/5/publish");
  });
});
