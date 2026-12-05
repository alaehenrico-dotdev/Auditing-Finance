/** A date field can hold half-typed or out-of-range text; only a complete YYYY-MM-DD is kept (empty means the sheet's date). */
export const dayValue = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
export const shortDate = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
export const longDate = (iso: string) =>
  new Date(iso + "T00:00:00").toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" });
