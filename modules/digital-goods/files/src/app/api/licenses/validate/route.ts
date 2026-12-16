import { z } from "zod";
import { db } from "@/lib/db";
import { withRoute } from "@/lib/http/route";
import { DOWNLOADABLE_STATUSES } from "@/modules/digital-goods/library";
import { hashLicenseKey, KEY_RE, normaliseKey } from "@/modules/digital-goods/licenses";

/**
 * Public license check for the seller's software (DIG-06). Answers only { valid } — no product,
 * owner or order details. Rate limited (strict class); keys carry 125 random bits, so guessing
 * is not practical even without the limit.
 */
const Body = z.object({ key: z.string().min(1).max(64) }).strict();

export const POST = withRoute({ access: "public", rateLimit: "strict", body: Body }, async ({ body }) => {
  const key = normaliseKey(body.key);
  if (!KEY_RE.test(key)) return { valid: false };
  const found = await db.licenseKey.findUnique({ where: { keyHash: hashLicenseKey(key) }, select: { status: true, grant: { select: { order: { select: { status: true } } } } } });
  const valid = found?.status === "active" && (DOWNLOADABLE_STATUSES as readonly string[]).includes(found.grant.order.status);
  return { valid };
});
