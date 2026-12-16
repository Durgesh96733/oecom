import "server-only";
import { z } from "zod";
import type { StepHandler } from "@/lib/checkout/types";
import { db } from "@/lib/db";
import { badRequest } from "@/lib/http/errors";
import { priceCart } from "@/lib/pricing";
import { methodsFor, storedAddress } from "@/modules/physical-goods/shipping";

/** Only a method id is accepted. The price is read from the database whenever the order is priced. */
export const handler: StepHandler = {
  schema: z.object({ methodId: z.string().min(1).max(64) }).strict(),
  async handle(ctx, raw) {
    const { methodId } = raw as { methodId: string };
    const address = storedAddress(ctx.data);
    if (!address) throw badRequest("Please enter a shipping address first.", "step_out_of_order");
    const { currency } = await priceCart(ctx.cart.id);
    const allowed = await methodsFor(db, address.country, currency);
    if (!allowed.some((m) => m.id === methodId)) throw badRequest("That shipping method is not available for your address.", "shipping_unavailable");
    return { methodId };
  },
};
