/** The two kinds of numbered slip: the cash advance slip (Nagastos) and the Pumasok na Pera slip. */
export type SlipKind = "CASH_ADVANCE" | "PUMASOK";

/** Slip numbers are the database id, shown as SL-000123 or PN-000123 (the same rules as the server's slipNumber.ts). */
export const formatSlip = (id: number, kind: SlipKind = "CASH_ADVANCE") => `${kind === "PUMASOK" ? "PN" : "SL"}-${String(id).padStart(6, "0")}`;

/** "123", "000123", "SL-000123", "pn 123" all mean slip 123. Anything else is not a slip number. */
export function parseSlip(input: string): number | null {
  const m = /^\s*(?:(?:sl|pn)[\s-]*)?(\d{1,9})\s*$/i.exec(input);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= 2147483647 ? n : null;
}

/**
 * Unused slips that match what has been typed so far, best first: numbers that START with the typed digits, then
 * numbers that merely contain them. Leading zeros and the "SL-" prefix do not matter. With nothing typed, the lowest
 * unused numbers are offered (slips are handed out in order). `exclude` removes slips already chosen elsewhere.
 */
export function suggestSlips(unused: readonly number[], typed: string, exclude: ReadonlySet<number> = new Set(), limit = 8): number[] {
  const q = typed.replace(/\D/g, "").replace(/^0+/, "");
  const starts: number[] = [];
  const contains: number[] = [];
  for (const id of unused) {
    if (exclude.has(id)) continue;
    if (q === "") {
      starts.push(id);
      if (starts.length >= limit) break;
      continue;
    }
    const s = String(id);
    if (s.startsWith(q)) starts.push(id);
    else if (s.includes(q)) contains.push(id);
    if (starts.length >= limit) break;
  }
  return [...starts, ...contains].slice(0, limit);
}

export type SlipState = "empty" | "unknown" | "invalid" | "duplicate" | "ok" | "unavailable";

/**
 * What to tell the person about the number in the box. `unused` is null when the list could not be loaded
 * (offline): then nothing is claimed, and the server checks it when the expense is marked Done.
 */
export function slipState(typed: string, unused: ReadonlySet<number> | null, takenElsewhere: ReadonlySet<number> = new Set()): SlipState {
  if (typed.trim() === "") return "empty";
  if (unused === null) return "unknown";
  const id = parseSlip(typed);
  if (id === null) return "invalid";
  if (takenElsewhere.has(id)) return "duplicate";
  return unused.has(id) ? "ok" : "unavailable";
}

export const SLIP_STATE_TEXT: Record<SlipState, string> = {
  empty: "",
  unknown: "",
  invalid: "That is not a slip number. Use the number printed on the slip, for example SL-000123 or PN-000123.",
  duplicate: "This slip is already typed on another line of this sheet.",
  ok: "Unused slip",
  unavailable: "Not an unused slip: it does not exist or was already used.",
};
