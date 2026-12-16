import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { AppError, conflict, unauthorized } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { REVIEW_MODERATION } from "@/modules/b2c-experience/settings";
import { cleanText, publicName } from "@/modules/b2c-experience/text";

/**
 * A product review (B2C-03). Verified customers who bought the product (a paid or delivered order),
 * one review per product. Plain text only: cleaned here, rendered escaped by React, never as HTML.
 */
const Body = z
  .object({
    productId: z.string().min(1).max(64),
    rating: z.number().int().min(1).max(5),
    title: z.string().min(1).max(200),
    body: z.string().min(1).max(4000),
  })
  .strict();

export const POST = withRoute({ access: "verified-customer", rateLimit: "strict", body: Body }, async ({ actor, body, ip }) => {
  if (actor.kind !== "user") throw unauthorized();
  const title = cleanText(body.title, 120);
  const text = cleanText(body.body, 2000);
  if (!title || !text) throw new AppError(400, "Please write a title and a review.", "empty_review");
  const bought = await db.orderLine.findFirst({ where: { productId: body.productId, order: { userId: actor.id, status: { in: ["paid", "fulfilled"] } } }, select: { id: true } });
  if (!bought) throw new AppError(403, "Only customers who bought this product can review it.", "not_a_buyer");
  const user = await db.user.findUniqueOrThrow({ where: { id: actor.id }, select: { name: true } });
  try {
    const r = await db.review.create({
      data: { productId: body.productId, userId: actor.id, rating: body.rating, title, body: text, author: publicName(user.name), status: REVIEW_MODERATION === "pre" ? "pending" : "published" },
    });
    await audit({ actor, action: "module.b2c-experience.review_created", target: `review:${r.id}`, detail: { productId: body.productId, status: r.status }, ip });
    return { id: r.id, status: r.status };
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") throw conflict("You have already reviewed this product.", "already_reviewed");
    throw e;
  }
});
