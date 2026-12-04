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
});
