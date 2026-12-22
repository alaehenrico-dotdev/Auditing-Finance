import { describe, expect, it } from "vitest";
import type { IncomeLine, ReportDto } from "../types";
import { buildDeck, buildPayload, newIncome, seedFields, startMode, startProblem } from "./sheetFields";

const sale = (over: Partial<IncomeLine>): IncomeLine => ({ ...newIncome(), id: 1, name: "Maria", amount: "500.00", ...over });
const sheet = (over: Partial<ReportDto>) => ({ branch: "", timeStart: "", timeEnd: "", otApproved: false, otApprovedBy: "", allowance: "0.00", startingChoice: null, startingNote: "", remarks: "", expenses: [], incomes: [], cashIns: [], ...over }) as unknown as ReportDto;

describe("seedFields with an unsaved draft", () => {
  it("keeps the server's amount on a sale confirmed since, with or without an estimate", () => {
    const before = sheet({ incomes: [sale({ amount: "450.00" })] });
    const draft = buildPayload(seedFields(before, null));
    const confirmed = sheet({ incomes: [sale({ settledAt: "2026-12-22T01:00:00.000Z" })] });
    expect(seedFields(confirmed, draft).incomes[0]).toMatchObject({ amount: "500.00", estimated: "" });
  });
  it("still brings back what was typed on an open sale", () => {
    const draft = buildPayload(seedFields(sheet({ incomes: [sale({ amount: "450.00" })] }), null));
    expect(seedFields(sheet({ incomes: [sale({})] }), draft).incomes[0].amount).toBe("450.00");
  });
  it("takes deposits from the server, not from an older draft", () => {
    const draft = buildPayload(seedFields(sheet({}), null));
    const later = sheet({ cashIns: [{ name: "Float", note: "", amount: "25.00" }] });
    expect(seedFields(later, draft).cashIns).toHaveLength(1);
  });
});

describe("buildDeck", () => {
  it("keeps the starting cash and deposit cards", () => {
    expect(buildDeck([], [sale({})], [{ name: "Float", note: "", amount: "25" }], true).map((s) => s.kind)).toEqual(["s", "i", "c"]);
  });
});

describe("startMode", () => {
  const from = (amount: string) => ({ date: "2026-12-20", amount, approved: false });
  it("follows the server: a previous remit below zero leaves the choice open", () => {
    expect(startMode(from("100.00"), "PREVIOUS")).toBe("PROVISIONAL");
    expect(startMode(from("-100.00"), "PREVIOUS")).toBe("CHOOSE");
    expect(startMode(from("-100.00"), "MANUAL")).toBe("MANUAL");
  });
});

describe("startProblem", () => {
  it("asks for a choice, and for a reason when the figure is typed", () => {
    expect(startProblem("CHOOSE", "")).toMatch(/Choose the starting cash/);
    expect(startProblem("MANUAL", " a ")).toMatch(/Say why/);
    expect(startProblem("MANUAL", "No cash on hand")).toBe("");
    for (const mode of ["OPEN", "CARRIED", "PROVISIONAL"] as const) expect(startProblem(mode, "")).toBe("");
  });
});
