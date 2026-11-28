import type { BILLING_FORMULAS } from "../config/constants";

export type BillingFormula = (typeof BILLING_FORMULAS)[number];

export interface BillingSettings {
  mealRate: number;
  billingFormula: BillingFormula;
  fixedMonthlyCharge: number;
}

export const round2 = (n: number): number => Math.round(Number((n * 100).toPrecision(12))) / 100;

/** Server rule: total = quantity × unit price (never trusted from the client). */
export const purchaseTotal = (quantity: number, unitPrice: number): number => round2(quantity * unitPrice);

/** Mirrors the frontend's `calculateMealCost` so bills match what admins previewed. */
export function calculateMealCost(meals: number, daysWithMeals: number, s: BillingSettings): number {
  switch (s.billingFormula) {
    case "PER_DAY_MEALS":
      return round2(s.mealRate * daysWithMeals);
    case "FIXED_PLUS_PER_MEAL":
      return round2(s.fixedMonthlyCharge + s.mealRate * meals);
    case "PER_MEAL":
    default:
      return round2(s.mealRate * meals);
  }
}

export interface DayMeals {
  breakfast: boolean;
  lunch: boolean;
  dinner: boolean;
}

export const mealsInDay = (d: DayMeals): number => Number(d.breakfast) + Number(d.lunch) + Number(d.dinner);
export const hasAnyMeal = (d: DayMeals): boolean => d.breakfast || d.lunch || d.dinner;
