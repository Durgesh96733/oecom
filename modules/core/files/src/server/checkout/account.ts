import "server-only";
import { z } from "zod";
import { HOOKS } from "@/generated/hooks";
import type { StepHandler } from "@/lib/checkout/types";
import { db } from "@/lib/db";
import { AppError, forbidden, unauthorized } from "@/lib/http/errors";

/**
 * Requires a signed-in customer with a verified e-mail, and binds the cart to them.
 * Guests (D17) pass only when an active module allows guest checkout for every item kind in the
 * cart (b2c-experience: physical-only carts, if the owner enabled it).
 */
export const handler: StepHandler = {
  schema: z.object({}).strict(),
  async handle(ctx) {
    if (ctx.actor.kind !== "user") throw unauthorized();
    if (ctx.actor.guest) {
      const kinds = [...new Set((await db.cartLine.findMany({ where: { cartId: ctx.cart.id }, select: { product: { select: { kind: true } } } })).map((l) => l.product.kind))];
      if (!HOOKS.some((h) => h.guestCheckout?.(kinds) === true)) throw new AppError(403, "Please create an account to buy these items.", "guest_not_allowed");
    } else if (!ctx.actor.emailVerified) throw forbidden();
    if (ctx.cart.userId && ctx.cart.userId !== ctx.actor.id) throw forbidden();
    if (!ctx.cart.userId) await db.cart.update({ where: { id: ctx.cart.id }, data: { userId: ctx.actor.id } });
    return { userId: ctx.actor.id };
  },
};
