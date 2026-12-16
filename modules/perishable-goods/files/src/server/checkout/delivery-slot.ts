import "server-only";
import { z } from "zod";
import type { StepHandler } from "@/lib/checkout/types";
import { db } from "@/lib/db";
import { badRequest } from "@/lib/http/errors";
import { slotProblem } from "@/modules/perishable-goods/slots";

/** PER-01: only a window id is accepted; the window is checked against the database (and again when the order is placed). */
export const handler: StepHandler = {
  schema: z.object({ slotId: z.string().min(1).max(64) }).strict(),
  async handle(ctx, raw) {
    const { slotId } = raw as { slotId: string };
    const lines = await db.cartLine.findMany({ where: { cartId: ctx.cart.id }, select: { productId: true } });
    const problem = await slotProblem(db, slotId, lines.map((l) => l.productId));
    if (problem) throw badRequest(problem, "slot_unavailable");
    return { slotId };
  },
};
