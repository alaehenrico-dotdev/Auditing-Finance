/** The word shown for a sheet status. The stored value stays PUBLISHED; people see "Submitted". */
export const statusLabel = (status: string) => (status === "PUBLISHED" ? "SUBMITTED" : status);
