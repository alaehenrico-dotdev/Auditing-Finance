import type { ExpenseCategory, PaymentType } from "../types";

/** Shown beside a sale paid by cheque: the photo of the cheque is its receipt. */
export const CHEQUE_REMINDER = "Reminder: upload a photo of the cheque (Mark done, then Receipt photo).";

export const PAYMENT_LABEL: Record<PaymentType, string> = { CASH: "Cash", GCASH: "GCash", BANK: "Bank", CHEQUE: "Cheque", CREDIT: "Utang (credit)" };
export const CATEGORY_LABEL: Record<ExpenseCategory, string> = { GAS: "Gas", SUPPLIES: "Supplies", FARE: "Fare", FOOD: "Food", ALLOWANCE: "Allowance", OTHER: "Other" };
