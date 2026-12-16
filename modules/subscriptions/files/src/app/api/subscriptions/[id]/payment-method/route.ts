import { env } from "@/lib/env";
import { AppError, conflict } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { isAllowedBillingRedirect, paymentProvider } from "@/lib/payments/provider";
import { EmptyBody, IdParams, isLive, loadOwned } from "@/modules/subscriptions/actions";

/**
 * Card update on the provider's hosted page (the store never sees card data). Owner only; the
 * page URL is created per request and must be a billing.stripe.com URL (SUB-06).
 */
export const POST = withRoute({ access: "customer", rateLimit: "strict", params: IdParams, body: EmptyBody }, async ({ actor, params }) => {
  const sub = await loadOwned(actor, params.id, "update-payment");
  if (!isLive(sub.status)) throw conflict("This subscription has ended.", "subscription_ended");
  const provider = paymentProvider();
  if (provider.name !== sub.provider || !sub.providerCustomerId) throw conflict("Card updates are not available for this subscription.", "not_available");
  const url = await provider.cardUpdateUrl(sub.providerCustomerId, sub.providerSubscriptionId, `${env().APP_URL}/account`);
  if (!url) throw conflict("Card updates are not available for this subscription.", "not_available");
  if (!isAllowedBillingRedirect(url)) throw new AppError(502, "The payment provider returned an unexpected address.", "bad_redirect");
  return { redirectUrl: url };
});
