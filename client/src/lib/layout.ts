import { useSyncExternalStore } from "react";

/** Which arrangement the sheet uses. "cards" is the card-style layout and the default; "classic" is the original page. Kept per device. */
export type SheetLayout = "classic" | "cards";
const KEY = "finance.layout";
const EVENT = "finance-layout-change";

export function currentLayout(): SheetLayout {
  try { return localStorage.getItem(KEY) === "classic" ? "classic" : "cards"; } catch { return "cards"; }
}

export function setLayout(l: SheetLayout): void {
  try { localStorage.setItem(KEY, l); } catch { /* the choice just will not be remembered */ }
  window.dispatchEvent(new Event(EVENT));
}

const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => { window.removeEventListener(EVENT, cb); window.removeEventListener("storage", cb); };
};

export function useLayout(): SheetLayout {
  return useSyncExternalStore(subscribe, currentLayout, () => "cards");
}
