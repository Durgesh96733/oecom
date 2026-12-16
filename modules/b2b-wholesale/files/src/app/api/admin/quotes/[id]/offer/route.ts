import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { lineTotal, MAX_MINOR, sum } from "@/lib/money";
import { assertCan } from "@/lib/policy";
import { parseLines } from "@/modules/b2b-wholesale/snapshots";

/**
 * Store admin (role + 2FA) offers prices for a requested quote: one unit price per requested
 * line (same order), shipping, and how many days the offer is valid. Only "requested" quotes
 * (compare-and-set); the total is computed here with integer money. Audited.
 */
const Params = z.object({ id: z.string().min(1).max(64) }).strict();
const Body = z
  .object({
    unitPricesMinor: z.array(z.number().int().min(0).max(MAX_MINOR)).min(1).max(50),
    shippingMinor: z.number().int().min(0).max(MAX_MINOR),
    validDays: z.number().int().min(1).max(60),
  })
  .strict();

export const POST = withRoute({ access: "admin", rateLimit: "strict", params: Params, body: Body }, async ({ actor, params, body, ip }) => {
  assertCan(actor, "admin:access", { type: "admin" });
  const q = await db.quote.findUnique({ where: { id: params.id } });
  if (!q) throw notFound();
  const lines = parseLines(q.linesJson);
  if (body.unitPricesMinor.length !== lines.length) throw badRequest("Give one price for every line.", "offer_lines");
  const totalMinor = sum([...lines.map((l, i) => lineTotal(body.unitPricesMinor[i] as number, l.quantity)), body.shippingMinor]);
  await db.$transaction(async (tx) => {
    const r = await tx.quote.updateMany({
      where: { id: q.id, status: "requested" },
      data: { status: "offered", offerJson: JSON.stringify(body.unitPricesMinor), shippingMinor: body.shippingMinor, totalMinor, validUntil: new Date(Date.now() + body.validDays * 86_400_000) },
    });
    if (r.count !== 1) throw conflict("Only requested quotes can be offered.", "not_requested");
    await audit({ actor, action: "module.b2b-wholesale.quote_offered", target: `quote:${q.id}`, detail: { total: totalMinor, currency: q.currency, validDays: body.validDays }, ip }, tx);
  });
  return { status: "offered", totalMinor };
});
