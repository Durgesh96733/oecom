import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { badRequest } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { assertCan } from "@/lib/policy";
import { HORIZON_DAYS } from "@/modules/perishable-goods/settings";

/** Adds a delivery window (store admin with 2FA; audited). */
const Body = z.object({ startsAt: z.iso.datetime(), endsAt: z.iso.datetime(), capacity: z.number().int().min(1).max(500) }).strict();

export const POST = withRoute({ access: "admin", rateLimit: "strict", body: Body }, async ({ actor, body, ip }) => {
  assertCan(actor, "admin:access", { type: "admin" });
  const startsAt = new Date(body.startsAt);
  const endsAt = new Date(body.endsAt);
  const now = Date.now();
  if (endsAt <= startsAt || endsAt.getTime() - startsAt.getTime() > 12 * 3_600_000) throw badRequest("A window must end after it starts, within 12 hours.", "bad_window");
  if (startsAt.getTime() < now || startsAt.getTime() > now + HORIZON_DAYS * 86_400_000) throw badRequest(`Windows must start within the next ${HORIZON_DAYS} days.`, "bad_window");
  const s = await db.$transaction(async (tx) => {
    const created = await tx.deliverySlot.create({ data: { startsAt, endsAt, capacity: body.capacity } });
    await audit({ actor, action: "module.perishable-goods.slot_created", target: `delivery-slot:${created.id}`, detail: { capacity: created.capacity }, ip }, tx);
    return created;
  });
  return { id: s.id };
});
