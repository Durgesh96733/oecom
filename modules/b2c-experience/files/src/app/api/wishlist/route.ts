import { z } from "zod";
import { db } from "@/lib/db";
import { notFound, unauthorized } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";

/** Adds a product to the caller's own wishlist (idempotent). At most 200 items. */
const Body = z.object({ productId: z.string().min(1).max(64) }).strict();

export const POST = withRoute({ access: "customer", rateLimit: "standard", body: Body }, async ({ actor, body }) => {
  if (actor.kind !== "user") throw unauthorized();
  const product = await db.product.findFirst({ where: { id: body.productId, active: true }, select: { id: true } });
  if (!product) throw notFound();
  if ((await db.wishlistItem.count({ where: { userId: actor.id } })) >= 200) return { saved: false, reason: "Your wishlist is full." };
  const item = await db.wishlistItem.upsert({ where: { userId_productId: { userId: actor.id, productId: product.id } }, create: { userId: actor.id, productId: product.id }, update: {} });
  return { saved: true, id: item.id };
});
