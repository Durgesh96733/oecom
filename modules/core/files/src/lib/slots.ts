import type { ReactNode } from "react";
import { SLOTS } from "@/generated/slots";

/**
 * Optional layout slots. Pages render the slots modules contributed for them, e.g. every
 * "cart.*" slot after the cart lines. Props per page are fixed:
 *   productPage.* { product }   cart.* { cart }   account.* { userId }
 *   orderDetail.* { orderId }   admin.* { }   checkout.* { ready, cart }
 */
type SlotComponent = (props: Record<string, unknown>) => ReactNode | Promise<ReactNode>;
const ALL = SLOTS as unknown as Readonly<Record<string, SlotComponent>>;

export function optionalSlot(name: string): SlotComponent | null {
  return Object.prototype.hasOwnProperty.call(ALL, name) ? (ALL[name] ?? null) : null;
}

export function slotGroup(prefix: string, exclude: readonly string[] = []): [string, SlotComponent][] {
  return Object.entries(ALL)
    .filter(([k]) => k.startsWith(prefix) && !exclude.includes(k))
    .sort(([a], [b]) => (a < b ? -1 : 1));
}
