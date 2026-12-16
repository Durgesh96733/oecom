import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { conflict } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { MAX_MINOR } from "@/lib/money";
import { assertCan } from "@/lib/policy";
import { STORE_CURRENCY } from "@/lib/store";
import { CODE_RE, generateCode } from "@/modules/b2c-experience/coupons";

/** Creates a promo code (store admin with 2FA; audited). No code given → a random 12-character code. */
const Body = z
  .object({
    code: z.string().trim().toUpperCase().regex(CODE_RE).optional(),
    type: z.enum(["percent", "fixed"]),
    // percent: 1–100 (whole percent); fixed: minor units of the store currency
    value: z.number().int().min(1).max(MAX_MINOR),
    minSubtotalMinor: z.number().int().min(0).max(MAX_MINOR).default(0),
    maxUses: z.number().int().min(1).max(1_000_000).nullable().default(null),
    oncePerCustomer: z.boolean().default(false),
    endsAt: z.iso.datetime().nullable().default(null),
  })
  .strict()
  .refine((b) => b.type !== "percent" || b.value <= 100, { message: "percent must be 1–100" });

export const POST = withRoute({ access: "admin", rateLimit: "strict", body: Body }, async ({ actor, body, ip }) => {
  assertCan(actor, "admin:access", { type: "admin" });
  const code = body.code ?? generateCode();
  const endsAt = body.endsAt ? new Date(body.endsAt) : null;
  if (endsAt && endsAt <= new Date()) throw conflict("The end date is in the past.", "ends_in_past");
  try {
    const c = await db.$transaction(async (tx) => {
      const created = await tx.coupon.create({
        data: { code, type: body.type, value: body.type === "percent" ? body.value * 100 : body.value, currency: body.type === "fixed" ? STORE_CURRENCY : null, minSubtotalMinor: body.minSubtotalMinor, maxUses: body.maxUses, oncePerCustomer: body.oncePerCustomer, endsAt },
      });
      await audit({ actor, action: "module.b2c-experience.coupon_created", target: `coupon:${created.id}`, detail: { type: created.type, value: created.value, maxUses: created.maxUses }, ip }, tx);
      return created;
    });
    return { id: c.id, code: c.code };
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") throw conflict("That code already exists.", "code_taken");
    throw e;
  }
});
