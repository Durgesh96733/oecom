import { withRoute } from "@/lib/http/route";
import { EmptyBody, IdParams, setCancel } from "@/modules/subscriptions/actions";

/** Undo a pending cancellation while the period is still running (owner only). */
export const POST = withRoute({ access: "customer", rateLimit: "strict", params: IdParams, body: EmptyBody }, async ({ actor, params, ip }) => {
  const s = await setCancel(actor, params.id, false, ip);
  return { cancelAtPeriodEnd: s.cancelAtPeriodEnd, currentPeriodEnd: s.currentPeriodEnd };
});
