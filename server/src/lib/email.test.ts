import { describe, expect, it } from "vitest";
import { isEmail } from "./email.js";

describe("isEmail", () => {
  it("accepts a normal address", () => expect(isEmail("admin@company.com")).toBe(true));
  it("rejects spaces, a second recipient and missing parts", () => {
    for (const v of ["", "admin", "a@b", "a b@c.com", "a@c.com,b@c.com", "a@c.com;b@c.com", "<a@c.com>", "@c.com"]) expect(isEmail(v)).toBe(false);
  });
  it("rejects an address over 255 characters", () => expect(isEmail(`${"a".repeat(250)}@c.com`)).toBe(false));
});
