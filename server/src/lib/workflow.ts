/**
 * Report lifecycle rules, kept free of Express/Prisma so they can be tested on their own.
 *
 *   DRAFT --publish--> PUBLISHED --approve--> APPROVED
 *     ^                    |                     |
 *     |                    +--return--> RETURNED +--reopen (with reason)--> RETURNED
 *     +------------------- RETURNED --publish--> PUBLISHED
 */
export type Status = "DRAFT" | "PUBLISHED" | "APPROVED" | "RETURNED";
export type Role = "ENCODER" | "ADMIN";

export type Check = { ok: true } | { ok: false; reason: string };
const ok: Check = { ok: true };
const no = (reason: string): Check => ({ ok: false, reason });

/** The encoder may change lines only while the sheet is theirs to work on. */
export function canEdit(status: Status): Check {
  return status === "DRAFT" || status === "RETURNED"
    ? ok
    : no(status === "PUBLISHED" ? "Published sheets are locked while the admin reviews them." : "Approved sheets are final.");
}

export const canPublish = canEdit;

export function canApprove(status: Status, approverId: number, preparedById: number): Check {
  if (status !== "PUBLISHED") return no("Only a published sheet can be approved.");
  if (approverId === preparedById) return no("You cannot approve a sheet you prepared yourself.");
  return ok;
}

export function canReturn(status: Status): Check {
  return status === "PUBLISHED" ? ok : no("Only a published sheet can be returned.");
}

/**
 * Cash can be taken out (with the passcode) of any sheet that is not final, and of the latest approved one (see
 * cashCarry.adjustReason, passed in as `approvedProblem`). Withdrawals are separate records, not edits to lines.
 */
export function canWithdraw(status: Status, approvedProblem = ""): Check {
  if (status !== "APPROVED") return ok;
  return approvedProblem ? no(approvedProblem) : ok;
}

export function canReopen(status: Status): Check {
  return status === "APPROVED" ? ok : no("Only an approved sheet can be reopened.");
}
