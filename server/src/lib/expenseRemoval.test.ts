import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { removedExpenseDetail } from "./expenseRemoval.js";

describe("removedExpenseDetail", () => {
  it("keeps the name, amount and each file's name and checksum", () => {
    const d = removedExpenseDetail(
      { id: 5, name: "sample", amount: new Prisma.Decimal("1000") },
      [{ expenseLineId: 5, originalName: "photo.jpg", sha256: "abcdef0123456789abcdef" }],
    );
    expect(d).toEqual({ kind: "expense", name: "sample", amount: "1000.00", removedExpense: true, removed: 1, files: ["photo.jpg (sha256 abcdef012345)"] });
  });
  it("lists at most ten files", () => {
    const many = Array.from({ length: 14 }, (_, i) => ({ expenseLineId: 1, originalName: `f${i}.jpg`, sha256: "0".repeat(64) }));
    const d = removedExpenseDetail({ id: 1, name: "x", amount: new Prisma.Decimal(1) }, many);
    expect(d.removed).toBe(14);
    expect(d.files).toHaveLength(10);
  });
});
