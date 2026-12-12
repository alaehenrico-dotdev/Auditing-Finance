/** "2:35 PM", with the day first when the deposit was made on another day than the sheet's. */
export function depositWhen(at: string | null | undefined, sheetDate: string): string {
  if (!at) return "";
  const d = new Date(at);
  const time = d.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });
  return d.toLocaleDateString("en-CA") === sheetDate ? time : `${d.toLocaleDateString("en-PH", { month: "short", day: "numeric" })}, ${time}`;
}

/** The summary line for one deposit: "Deposit by Admin (Maria) · 2:35 PM". */
export function depositLabel(by: string | null | undefined, at: string | null | undefined, sheetDate: string): string {
  const when = depositWhen(at, sheetDate);
  return `Deposit by Admin${by ? ` (${by})` : ""}${when ? ` · ${when}` : ""}`;
}
