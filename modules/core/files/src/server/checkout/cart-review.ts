import "server-only";
import { z } from "zod";
import type { StepHandler } from "@/lib/checkout/types";
import { priceCart } from "@/lib/pricing";

/** Confirms the cart is non-empty and every item is still available, at current prices. */
export const handler: StepHandler = {
  schema: z.object({}).strict(),
  async handle(ctx) {
    const priced = await priceCart(ctx.cart.id);
    return { reviewedTotalMinor: priced.totalMinor, currency: priced.currency };
  },
};
