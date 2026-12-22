/** The words typed in a card search box; every one of them must match. */
export const searchWords = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean);

/** A slip number without its prefix and zeros, so typing 42 finds SL-000042. */
export const slipDigits = (slip: string) => slip.replace(/\D/g, "").replace(/^0+/, "");
