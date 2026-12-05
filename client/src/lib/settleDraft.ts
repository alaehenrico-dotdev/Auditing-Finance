/**
 * What the encoder has typed into the Mark done dialog (slip number and the liquidation items), kept on this device per
 * expense line. Closing the dialog, switching to other work or reloading the page does not lose it; it is cleared only
 * when the line is actually marked Done. The receipt photos need no such copy: they are already saved on the line.
 */
export interface SettleItem { label: string; amount: string }
export interface SettleDraft { slip: string; items: SettleItem[] }

const key = (lineId: number) => `finance.settleDraft.${lineId}`;

export function loadSettleDraft(lineId: number): SettleDraft | null {
  try {
    const raw = localStorage.getItem(key(lineId));
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<SettleDraft>;
    const items = Array.isArray(d.items) ? d.items.filter((i) => i && typeof i.label === "string" && typeof i.amount === "string").slice(0, 30) : [];
    return { slip: typeof d.slip === "string" ? d.slip : "", items: items.length ? items : [{ label: "", amount: "" }] };
  } catch {
    return null;
  }
}

export function saveSettleDraft(lineId: number, d: SettleDraft) {
  try {
    const empty = d.slip.trim() === "" && d.items.every((i) => i.label.trim() === "" && i.amount.trim() === "");
    if (empty) localStorage.removeItem(key(lineId));
    else localStorage.setItem(key(lineId), JSON.stringify(d));
  } catch { /* storage full or blocked: the dialog still works, it just will not be remembered */ }
}

export function clearSettleDraft(lineId: number) {
  try { localStorage.removeItem(key(lineId)); } catch { /* ignore */ }
}
