import "server-only";
import { db } from "@/lib/db";
import type { Actor } from "@/lib/session";
import { membership } from "./company";

/**
 * An order of the caller's company (B2BX-01), or null. The order is loaded by id and then must
 * carry the caller's company id; anything else is "not found".
 */
export async function companyOrder(actor: Actor, orderId: string) {
  if (actor.kind !== "user") return null;
  const m = await membership(actor.id);
  if (!m) return null;
  const order = await db.order.findUnique({ where: { id: orderId }, include: { lines: true } });
  if (!order || order.companyId !== m.companyId) return null;
  return { order, company: m.company };
}
