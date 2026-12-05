/**
 * "Mark done" (remit, sukli, receipts and the Pending list) is parked, not removed. Remits are now typed straight into
 * the Pumasok na Pera table. To bring the old flow back set VITE_ENABLE_SETTLE=true for the client and ENABLE_SETTLE=true
 * for the server. Sheets that already have Done lines keep showing them either way, so the totals are never hidden.
 */
export const SETTLE_ENABLED = import.meta.env.VITE_ENABLE_SETTLE === "true";
