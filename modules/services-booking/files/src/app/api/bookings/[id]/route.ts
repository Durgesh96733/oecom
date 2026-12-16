import { z } from "zod";
import { unauthorized } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { cancel, reschedule, viewBooking } from "@/modules/services-booking/actions";

/** SVC-02: the caller's own booking only (404 otherwise). Changes up to 24 hours before the start. */
const Params = z.object({ id: z.string().min(1).max(64) }).strict();
const Body = z.object({ slotId: z.string().min(1).max(64) }).strict();

export const GET = withRoute({ access: "customer", rateLimit: "standard", params: Params }, async ({ actor, params }) => viewBooking(actor, params.id));

export const PATCH = withRoute({ access: "customer", rateLimit: "strict", params: Params, body: Body }, async ({ actor, params, body, ip }) => {
  if (actor.kind !== "user") throw unauthorized();
  return reschedule(actor, params.id, body.slotId, ip);
});

export const DELETE = withRoute({ access: "customer", rateLimit: "strict", params: Params }, async ({ actor, params, ip }) => {
  if (actor.kind !== "user") throw unauthorized();
  return cancel(actor, params.id, ip);
});
