import { z } from "zod";
import { db } from "@/lib/db";
import { notFound } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { authorize } from "@/lib/policy";

/** B2C-04: removes an item from the caller's OWN wishlist; another customer's item is "not found". */
const Params = z.object({ id: z.string().min(1).max(64) }).strict();

export const DELETE = withRoute({ access: "customer", rateLimit: "standard", params: Params }, async ({ actor, params }) => {
  const item = await db.wishlistItem.findUnique({ where: { id: params.id } });
  if (!item || !authorize(actor, "wishlist-item:delete", { type: "module", kind: "wishlist-item", ownerId: item.userId })) throw notFound();
  await db.wishlistItem.deleteMany({ where: { id: item.id, userId: item.userId } });
  return { removed: true };
});
