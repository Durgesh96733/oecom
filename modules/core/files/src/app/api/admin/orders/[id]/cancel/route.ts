import { z } from "zod";
import { cancelOfflineOrder } from "@/lib/checkout/engine";
import { withRoute } from "@/lib/http/route";
import { assertCan } from "@/lib/policy";

/** Cancel an unpaid pay-later order (D16): admin + 2FA; stock is released. Audited by the state machine. */
const Params = z.object({ id: z.string().min(1).max(64) }).strict();
const Body = z.object({ reason: z.string().regex(/^[A-Za-z0-9 .,'/_#-]{3,120}$/) }).strict();

export const POST = withRoute({ access: "admin", rateLimit: "strict", params: Params, body: Body }, async ({ actor, params, body }) => {
  assertCan(actor, "admin:access", { type: "admin" });
  if (actor.kind !== "user") throw new Error("unreachable");
  return cancelOfflineOrder(actor, params.id, body.reason);
});
