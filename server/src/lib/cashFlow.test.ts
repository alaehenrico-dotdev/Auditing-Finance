import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { buildFlow, type FlowSheet } from "./cashFlow.js";

const D = (v: string) => new Prisma.Decimal(v);
const sheet = (id: number, date: string, o: Partial<FlowSheet> = {}): FlowSheet => ({
  id, reportDate: new Date(`${date}T00:00:00Z`), status: "APPROVED", allowance: D("1000"), cashBenta: D("500"), cashIn: D("0"), totalGastos: D("200"),
  totalRemitted: D("0"), totalWithdrawn: D("0"), moneyRemit: D("1300"), receivedCash: D("1300"), ...o,
});

describe("buildFlow", () => {
  it("is clean when each day starts with the previous closing cash and the figures add up", () => {
    const f = buildFlow([sheet(1, "2026-12-01"), sheet(2, "2026-12-02", { allowance: D("1300"), moneyRemit: D("1600"), receivedCash: D("1600") })], null);
    expect(f.issues).toEqual([]);
    expect(f.closing).toBe("1600.00");
  });
  it("flags a broken carry, a wrong Money Remit and a variance", () => {
    const f = buildFlow([sheet(1, "2026-12-01", { receivedCash: D("1250") }), sheet(2, "2026-12-02", { allowance: D("1000"), moneyRemit: D("1400") })], null);
    expect(f.issues.map((i) => i.text.split(" ")[0])).toEqual(["Variance", "Money", "Starting", "Variance"]);
    expect(f.rows[0]!.variance).toBe("-50.00");
  });
  it("checks the first row against the closing cash before the range", () => {
    expect(buildFlow([sheet(1, "2026-12-01")], D("900")).issues[0]!.text).toContain("100.00");
  });
});
