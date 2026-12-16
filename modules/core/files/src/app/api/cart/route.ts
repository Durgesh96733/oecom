import { z } from "zod";
import { cartCookieHeader, createCart, findCart, findCartFor, readCartToken, setLine } from "@/lib/cart";
import { withRoute } from "@/lib/http/route";
import { assertCan } from "@/lib/policy";
import { priceCart } from "@/lib/pricing";

export const GET = withRoute({ access: "public", rateLimit: "standard" }, async ({ req, actor }) => {
  const cart = await findCartFor(actor, readCartToken(req.headers));
  if (!cart || cart.lines.length === 0) return { lines: [], totalMinor: 0 };
  assertCan(actor, "cart:read", { type: "cart", ownerId: cart.userId, holdsCartToken: true });
  return { ...(await priceCart(cart.id)) };
});

// Only a product id and a quantity are accepted. There is no price, total or currency field.
const SetLine = z
  .object({ productId: z.string().min(1).max(64), variantId: z.string().min(1).max(64).nullable().optional(), quantity: z.number().int().min(0).max(10_000) })
  .strict();

export const POST = withRoute({ access: "public", rateLimit: "standard", body: SetLine }, async ({ req, actor, body }) => {
  let token = readCartToken(req.headers);
  let cart = await findCartFor(actor, token);
  let setCookie: string | null = null;
  if (!cart) {
    const created = await createCart(actor.kind === "user" ? actor.id : null);
    token = created.token;
    setCookie = cartCookieHeader(created.token);
    cart = await findCart(token);
  }
  if (!cart) throw new Error("cart creation failed");
  assertCan(actor, "cart:write", { type: "cart", ownerId: cart.userId, holdsCartToken: true });
  await setLine(cart.id, body.productId, body.variantId ?? null, body.quantity);
  const lines = await findCart(token);
  const res = Response.json({ ok: true, items: lines?.lines.reduce((n, l) => n + l.quantity, 0) ?? 0 }, { headers: { "cache-control": "no-store" } });
  if (setCookie) res.headers.append("set-cookie", setCookie);
  return res;
});
