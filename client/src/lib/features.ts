/**
 * "Mark done" (remit, sukli, receipts and the Pending list) is on by default. To park it again set VITE_ENABLE_SETTLE=false
 * for the client and ENABLE_SETTLE=false for the server. Sheets that already have Done lines show them either way.
 */
export const SETTLE_ENABLED = import.meta.env.VITE_ENABLE_SETTLE !== "false";
