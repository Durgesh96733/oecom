import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { badRequest, notFound } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { assertCan } from "@/lib/policy";
import { BUFFER_MINUTES, HORIZON_DAYS, SERVICE_KIND, SLOT_MINUTES } from "@/modules/services-booking/settings";

/**
 * Creates a run of consecutive slots for one service: `count` slots of the default length, with the
 * owner's buffer between them (store admin with 2FA; audited).
 */
const Body = z
  .object({
    productId: z.string().min(1).max(64),
    startsAt: z.iso.datetime(),
    count: z.number().int().min(1).max(50),
    capacity: z.number().int().min(1).max(100).default(1),
    minutes: z.number().int().min(5).max(480).optional(),
  })
  .strict();

export const POST = withRoute({ access: "admin", rateLimit: "strict", body: Body }, async ({ actor, body, ip }) => {
  assertCan(actor, "admin:access", { type: "admin" });
  const product = await db.product.findFirst({ where: { id: body.productId, kind: SERVICE_KIND, active: true }, select: { id: true } });
  if (!product) throw notFound();
  const len = (body.minutes ?? SLOT_MINUTES) * 60_000;
  const step = len + BUFFER_MINUTES * 60_000;
  const first = new Date(body.startsAt).getTime();
  const last = first + (body.count - 1) * step;
  if (first < Date.now() || last > Date.now() + HORIZON_DAYS * 86_400_000) throw badRequest(`Slots must be within the next ${HORIZON_DAYS} days.`, "bad_slot");
  const rows = Array.from({ length: body.count }, (_, i) => ({ productId: product.id, startsAt: new Date(first + i * step), endsAt: new Date(first + i * step + len), capacity: body.capacity }));
  await db.$transaction(async (tx) => {
    await tx.bookingSlot.createMany({ data: rows });
    await audit({ actor, action: "module.services-booking.slots_created", target: `product:${product.id}`, detail: { count: rows.length, capacity: body.capacity }, ip }, tx);
  });
  return { created: rows.length };
});
