import { z } from "zod";
import { recordOfflinePayment } from "@/lib/checkout/engine";
import { withRoute } from "@/lib/http/route";
import { MAX_MINOR } from "@/lib/money";
import { assertCan } from "@/lib/policy";

/** Record the payment of a pay-later order (D16): admin + 2FA; amount must equal the order total. */
const Params = z.object({ id: z.string().min(1).max(64) }).strict();
const Body = z.object({ amountMinor: z.number().int().min(0).max(MAX_MINOR), reference: z.string().regex(/^[A-Za-z0-9 ./_#-]{1,60}$/) }).strict();

export const POST = withRoute({ access: "admin", rateLimit: "strict", params: Params, body: Body }, async ({ actor, params, body, ip }) => {
  assertCan(actor, "admin:access", { type: "admin" });
  if (actor.kind !== "user") throw new Error("unreachable");
  return recordOfflinePayment(actor, params.id, body.amountMinor, body.reference, ip);
});
