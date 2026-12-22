import { describe, expect, it } from "vitest";
import { passwordProblem } from "./password.js";

describe("passwordProblem", () => {
  it("accepts a long, different password", () => {
    expect(passwordProblem("correct-horse-battery", "temp1234", "encoder")).toBeNull();
  });
  it("rejects short, unchanged, username-containing and repeated passwords", () => {
    expect(passwordProblem("short1", "temp1234", "encoder")).not.toBeNull();
    expect(passwordProblem("temporary-pass-1", "temporary-pass-1", "encoder")).not.toBeNull();
    expect(passwordProblem("my-Encoder-pass-9", "x", "encoder")).not.toBeNull();
    expect(passwordProblem("aaaaaaaaaaaa", "x", "encoder")).not.toBeNull();
  });
  it("rejects more than 72 bytes (bcrypt would cut it silently)", () => {
    expect(passwordProblem("x1".repeat(40), "a", "u")).not.toBeNull();
    expect(passwordProblem("é".repeat(40), "a", "u")).not.toBeNull(); // 80 bytes
  });
  it("rejects the passwords everyone tries first, but not longer phrases that contain one", () => {
    for (const p of ["Password123!", "1234567890", "qwertyuiop1", "Alaeh-2026", "finance2026", "Welcome@2026"]) expect(passwordProblem(p, "x", "ana"), p).toMatch(/easy to guess/);
    for (const p of ["finance-river-lamp", "mango77-kalesa"]) expect(passwordProblem(p, "x", "ana"), p).toBeNull();
  });
});
