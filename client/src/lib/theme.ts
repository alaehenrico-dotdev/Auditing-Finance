/** Light / dark. The saved choice wins; otherwise the device's own setting is followed. */
export type Theme = "light" | "dark";
const KEY = "finance.theme";

const systemTheme = (): Theme => (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light");

export function currentTheme(): Theme {
  const saved = localStorage.getItem(KEY);
  return saved === "dark" || saved === "light" ? saved : systemTheme();
}

export function applyTheme(t: Theme): void {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#15140f" : "#F6F4EF");
}

export function setTheme(t: Theme): void {
  try { localStorage.setItem(KEY, t); } catch { /* the choice just will not be remembered */ }
  applyTheme(t);
}
