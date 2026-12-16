import "server-only";
import { z } from "zod";
import type { StepHandler } from "@/lib/checkout/types";
import { db } from "@/lib/db";
import { badRequest } from "@/lib/http/errors";
import { serviceOf, slotProblem } from "@/modules/services-booking/slots";

/** SVC-01: only a slot id; it must belong to the service in the cart and be free (checked again at order time). */
export const handler: StepHandler = {
  schema: z.object({ slotId: z.string().min(1).max(64) }).strict(),
  async handle(ctx, raw) {
    const { slotId } = raw as { slotId: string };
    const svc = await serviceOf(db, await db.cartLine.findMany({ where: { cartId: ctx.cart.id }, select: { productId: true, quantity: true } }));
    if (!svc) throw badRequest("There is no service in your cart.", "no_service");
    if ("error" in svc) throw badRequest(svc.error, "service_cart");
    const problem = await slotProblem(db, slotId, svc.productId);
    if (problem) throw badRequest(problem, "slot_unavailable");
    return { slotId };
  },
};
