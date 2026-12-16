import "server-only";
import { randomBytes } from "node:crypto";
import { audit } from "./audit";
import type { Tx } from "./db";
import type { Actor } from "./session";

/**
 * Order state machine (order-state-machine). The only way to change Order.status.
 * Illegal transitions are rejected and audited; every legal one is audited in the same transaction.
 */
export const ORDER_STATES = ["pending_payment", "confirmed_unpaid", "shipped_unpaid", "paid", "fulfilled", "cancelled", "expired", "refunded"] as const;
export type OrderState = (typeof ORDER_STATES)[number];

/**
 * Pay-later orders (D16: cash on delivery, net terms): pending_payment -> confirmed_unpaid (no
 * expiry) -> shipped_unpaid; they become paid/fulfilled only when an admin records the payment.
 */
const ALLOWED: Readonly<Record<OrderState, readonly OrderState[]>> = {
  pending_payment: ["paid", "confirmed_unpaid", "cancelled", "expired"],
  confirmed_unpaid: ["paid", "shipped_unpaid", "cancelled"],
  shipped_unpaid: ["fulfilled", "cancelled"],
  paid: ["fulfilled", "refunded"],
  fulfilled: ["refunded"],
  cancelled: [],
  expired: [],
  refunded: [],
};

/** States in which a pay-later order is waiting for its payment to be recorded. */
export const UNPAID_OFFLINE: readonly OrderState[] = ["confirmed_unpaid", "shipped_unpaid"];

export function canTransition(from: string, to: OrderState): boolean {
  return (ORDER_STATES as readonly string[]).includes(from) && ALLOWED[from as OrderState].includes(to);
}

export class IllegalTransitionError extends Error {}

/**
 * Compare-and-set: the update only succeeds if the status is still `from`, so two concurrent
 * transitions (e.g. a duplicated webhook) cannot both apply.
 */
export async function transitionOrder(
  tx: Tx,
  order: { id: string; status: string },
  to: OrderState,
  actor: Actor | null,
  reason: string,
): Promise<void> {
  if (!canTransition(order.status, to)) {
    await audit({ actor, action: "order.transition_rejected", target: `order:${order.id}`, detail: { from: order.status, to, reason } }, tx);
    throw new IllegalTransitionError(`${order.status} -> ${to} is not allowed`);
  }
  const res = await tx.order.updateMany({ where: { id: order.id, status: order.status }, data: { status: to } });
  if (res.count !== 1) throw new IllegalTransitionError("order changed concurrently");
  await audit({ actor, action: "order.status_changed", target: `order:${order.id}`, detail: { from: order.status, to, reason } }, tx);
}

/** Human-readable order number (not a secret; ids are separate). */
export function orderNumber(): string {
  // 40 bits of randomness in a readable form, e.g. ORD-7K2M-QX4P
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(8);
  let s = "";
  for (let i = 0; i < 8; i++) s += alphabet[(bytes[i] ?? 0) % alphabet.length];
  return `ORD-${s.slice(0, 4)}-${s.slice(4)}`;
}
