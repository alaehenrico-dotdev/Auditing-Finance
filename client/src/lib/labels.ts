import type { ExpenseCategory, PaymentType } from "../types";

export const PAYMENT_LABEL: Record<PaymentType, string> = { CASH: "Cash", GCASH: "GCash", BANK: "Bank", CREDIT: "Utang (credit)" };
export const CATEGORY_LABEL: Record<ExpenseCategory, string> = { GAS: "Gas", SUPPLIES: "Supplies", FARE: "Fare", FOOD: "Food", ALLOWANCE: "Allowance", OTHER: "Other" };
