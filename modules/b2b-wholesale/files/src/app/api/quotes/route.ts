import { z } from "zod";
import { audit } from "@/lib/audit";
import { readCartToken } from "@/lib/cart";
import { checkoutReady } from "@/lib/checkout/engine";
import { db } from "@/lib/db";
import { conflict } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { priceCart } from "@/lib/pricing";
import { requireMember } from "@/modules/b2b-experience/company";
import { MAX_OPEN_PER_COMPANY } from "@/modules/b2b-wholesale/tiers";

/**
 * Request a quote instead of paying: snapshots a COMPLETED checkout (lines, list prices at
 * request time, step data such as the shipping address). Members of approved companies only.
 */
export const POST = withRoute({ access: "verified-customer", rateLimit: "strict", body: z.object({}).strict() }, async ({ req, actor, ip }) => {
  const m = await requireMember(actor, { approved: true });
  const { cart, progress } = await checkoutReady(actor, readCartToken(req.headers));
  const priced = await priceCart(cart.id, undefined, progress.data);
  if ((await db.quote.count({ where: { companyId: m.companyId, status: { in: ["requested", "offered"] } } })) >= MAX_OPEN_PER_COMPANY) throw conflict("Your company has too many open quotes.", "too_many_open");
  const lines = priced.lines.map((l) => ({ productId: l.productId, variantId: l.variantId, name: l.name, variantName: l.variantName, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor }));
  const q = await db.$transaction(async (tx) => {
    const created = await tx.quote.create({ data: { companyId: m.companyId, requestedById: m.userId, currency: priced.currency, linesJson: JSON.stringify(lines), stepDataJson: JSON.stringify(progress.data) } });
    await audit({ actor, action: "module.b2b-wholesale.quote_requested", target: `quote:${created.id}`, detail: { lines: lines.length }, ip }, tx);
    return created;
  });
  return { quote: { id: q.id, status: q.status } };
});
