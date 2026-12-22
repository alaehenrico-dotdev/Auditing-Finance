import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetCopies } from "./draftStore";

describe("forgetCopies", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("removes the offline copies on sign-out but keeps unsaved drafts and settings", () => {
    const store: Record<string, unknown> = { "finance.copy:1:5": "x", "finance.cache:1:list": "x", "finance.draft:1:5": "x", "finance.theme": "dark" };
    Object.defineProperty(store, "removeItem", { value: (k: string) => { delete store[k]; } });
    vi.stubGlobal("localStorage", store);
    forgetCopies();
    expect(Object.keys(store)).toEqual(["finance.draft:1:5", "finance.theme"]);
  });
});
