import { describe, expect, it } from "vitest";
import { digestMail } from "./digest.js";

const now = new Date("2026-12-18T01:00:00Z");

describe("digestMail", () => {
  it("is null on a quiet day", () => expect(digestMail([], [], now, "https://x")).toBeNull());

  it("lists missing days and sheets waiting, with links", () => {
    const m = digestMail(["2026-12-15"], [{ id: 9, date: "2026-12-14", preparedBy: "Ana", publishedAt: new Date("2026-12-15T02:00:00Z") }], now, "https://x")!;
    expect(m.title).toBe("1 day without a sheet and 1 sheet waiting");
    expect(m.items[0]).toEqual({ text: "No sheet submitted for Tue, Dec 15, 2026", path: "/admin/monitoring" });
    expect(m.items[1]!.text).toBe("Mon, Dec 14, 2026 by Ana has waited 2 days for approval");
    expect(m.items[1]!.path).toBe("/admin/reports/9");
  });

  it("pluralises and handles one kind alone", () => {
    expect(digestMail(["2026-12-14", "2026-12-15"], [], now, "https://x")!.title).toBe("2 days without a sheet");
  });
});
