import { z } from "zod";
import { auth } from "@/lib/auth";
import { findCartFor, readCartToken } from "@/lib/cart";
import { db } from "@/lib/db";
import { AppError, conflict, notFound } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { GUEST_CHECKOUT, GUEST_KINDS } from "@/modules/b2c-experience/settings";

/**
 * D17: start a guest checkout. Creates a temporary (anonymous) account and session on the server —
 * Better Auth's own anonymous endpoint is blocked — only for a visitor who is not signed in and
 * holds a cart with nothing but physical items. The e-mail is a contact address for this order; it is
 * not verified and nothing is sent to it.
 */
const Body = z.object({ email: z.email().max(254) }).strict();

export const POST = withRoute({ access: "public", rateLimit: "strict", body: Body }, async ({ req, actor, body }) => {
  if (!GUEST_CHECKOUT) throw notFound();
  if (actor.kind === "user") throw conflict("You are already signed in.", "already_signed_in");
  const cart = await findCartFor(actor, readCartToken(req.headers));
  if (!cart || cart.lines.length === 0) throw conflict("Your cart is empty.", "empty_cart");
  if (!cart.lines.every((l) => GUEST_KINDS.has(l.product.kind))) throw new AppError(403, "Please create an account to buy these items.", "guest_not_allowed");

  const { headers, response } = await auth.api.signInAnonymous({ headers: req.headers, returnHeaders: true });
  await db.user.update({ where: { id: response.user.id }, data: { guestEmail: body.email.trim().toLowerCase() } });
  const res = new Response(JSON.stringify({ guest: true }), { status: 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  for (const c of headers.getSetCookie()) res.headers.append("set-cookie", c);
  return res;
});
