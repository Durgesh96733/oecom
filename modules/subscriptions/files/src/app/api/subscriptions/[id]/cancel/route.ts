import { withRoute } from "@/lib/http/route";
import { EmptyBody, IdParams, setCancel } from "@/modules/subscriptions/actions";

/** Cancel at the end of the paid period (SUB-01: owner only). */
export const POST = withRoute({ access: "customer", rateLimit: "strict", params: IdParams, body: EmptyBody }, async ({ actor, params, ip }) => {
  const s = await setCancel(actor, params.id, true, ip);
  return { cancelAtPeriodEnd: s.cancelAtPeriodEnd, currentPeriodEnd: s.currentPeriodEnd };
});
