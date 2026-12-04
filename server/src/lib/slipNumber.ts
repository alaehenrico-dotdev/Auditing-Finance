/** Slips are numbered by their database id and printed as SL-000123. */
export const formatSlip = (id: number) => `SL-${String(id).padStart(6, "0")}`;

/** Accepts what a person might type: "123", "000123", "SL-000123", "sl 123". Returns null when it is not a slip number. */
export function parseSlipNumber(input: string): number | null {
  const m = /^\s*(?:sl[\s-]*)?(\d{1,9})\s*$/i.exec(input);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= 2147483647 ? n : null;
}
