import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { isDbBusy } from "./dbBusy.js";

const known = (code: string, meta?: Record<string, unknown>) => new Prisma.PrismaClientKnownRequestError("x", { code, clientVersion: "x", meta });

describe("isDbBusy", () => {
  it("knows a database that is down, full or deadlocked", () => {
    expect(isDbBusy(new Prisma.PrismaClientInitializationError("down", "x"))).toBe(true);
    for (const code of ["P1001", "P2024", "P2028", "P2034"]) expect(isDbBusy(known(code))).toBe(true);
    expect(isDbBusy(known("P2010", { code: "1213" }))).toBe(true);
  });
  it("leaves real faults alone", () => {
    expect(isDbBusy(known("P2002"))).toBe(false);
    expect(isDbBusy(known("P2010", { code: "1064" }))).toBe(false);
    expect(isDbBusy(new Error("bug"))).toBe(false);
  });
});
