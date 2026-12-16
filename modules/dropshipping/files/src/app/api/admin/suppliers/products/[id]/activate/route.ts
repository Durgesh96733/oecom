import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { badRequest, notFound } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { MAX_MINOR } from "@/lib/money";
import { assertCan } from "@/lib/policy";

/** The owner prices and publishes a supplier draft (DRP-03). The price must be above the supplier's cost. */
const Params = z.object({ id: z.string().min(1).max(64) }).strict();
const Body = z.object({ priceMinor: z.number().int().min(1).max(MAX_MINOR) }).strict();

export const POST = withRoute({ access: "admin", rateLimit: "strict", params: Params, body: Body }, async ({ actor, params, body, ip }) => {
  assertCan(actor, "admin:access", { type: "admin" });
  const sp = await db.supplierProduct.findUnique({ where: { productId: params.id } });
  if (!sp) throw notFound();
  if (body.priceMinor <= sp.costMinor) throw badRequest("The price must be higher than the supplier's cost.", "no_margin");
  await db.$transaction(async (tx) => {
    await tx.product.update({ where: { id: sp.productId }, data: { priceMinor: body.priceMinor, active: true } });
    await audit({ actor, action: "module.dropshipping.product_activated", target: `product:${sp.productId}`, detail: { price: body.priceMinor, cost: sp.costMinor }, ip }, tx);
  });
  return { active: true };
});
