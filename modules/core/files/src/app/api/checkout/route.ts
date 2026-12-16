import { z } from "zod";
import { readCartToken } from "@/lib/cart";
import { placeOrder } from "@/lib/checkout/engine";
import { env } from "@/lib/env";
import { withRoute } from "@/lib/http/route";
import { isAllowedPaymentRedirect } from "@/lib/payments/provider";

/** Places the order. Prices, totals and eligibility are computed on the server; the body only names a payment method. */
// `method` chooses a pay-later method offered by an active module (D16); default: pay online now.
const Body = z.object({ method: z.string().regex(/^[a-z][a-z-]{1,20}$/).optional() }).strict();

// Guests (D17) may place orders; the account step already decided whether this cart allows them.
export const POST = withRoute({ access: "customer", guests: true, rateLimit: "strict", body: Body }, async ({ req, actor, ip, body }) => {
  const result = await placeOrder(actor, readCartToken(req.headers), ip, body.method ?? "online");
  if (!isAllowedPaymentRedirect(result.redirectUrl, env().APP_URL)) throw new Error("unexpected payment redirect");
  return result;
});
