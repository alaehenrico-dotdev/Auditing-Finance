export type SlipKind = "CASH_ADVANCE" | "PUMASOK";

/** Slips are numbered by their database id: SL-000123 for a cash advance slip, PN-000123 for a Pumasok na Pera slip. */
export const formatSlip = (id: number, kind: SlipKind = "CASH_ADVANCE") => `${kind === "PUMASOK" ? "PN" : "SL"}-${String(id).padStart(6, "0")}`;

/** Accepts what a person might type: "123", "000123", "SL-000123", "pn 123". Returns null when it is not a slip number. */
export function parseSlipNumber(input: string): number | null {
  const m = /^\s*(?:(?:sl|pn)[\s-]*)?(\d{1,9})\s*$/i.exec(input);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= 2147483647 ? n : null;
}
