import "server-only";
import { SETTINGS } from "@/generated/settings";
import type { Tx } from "@/lib/db";

export const INTERVALS = {
  monthly: { interval: "month", intervalCount: 1, label: "month", days: 31 },
  quarterly: { interval: "month", intervalCount: 3, label: "3 months", days: 92 },
  yearly: { interval: "year", intervalCount: 1, label: "year", days: 366 },
} as const;
export type IntervalKey = keyof typeof INTERVALS;

export const isInterval = (v: string): v is IntervalKey => Object.prototype.hasOwnProperty.call(INTERVALS, v);

/** The owner's free-trial length (0–90 days, validated by the generator). */
export const TRIAL_DAYS = typeof SETTINGS["trialDays"] === "number" ? Math.max(0, Math.min(90, SETTINGS["trialDays"])) : 0;

/** The plan behind a product, or null if the product is not a plan. */
export async function planForProduct(tx: Tx, productId: string) {
  return tx.plan.findUnique({ where: { productId } });
}

/** If this order is a plan order: its single line's plan. */
export async function planForOrder(tx: Tx, orderId: string) {
  const lines = await tx.orderLine.findMany({ where: { orderId }, select: { productId: true } });
  for (const l of lines) {
    const plan = await planForProduct(tx, l.productId);
    if (plan) return plan;
  }
  return null;
}
