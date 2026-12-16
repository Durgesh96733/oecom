import { z } from "zod";
import { audit } from "@/lib/audit";
import { HOOKS } from "@/generated/hooks";
import { db } from "@/lib/db";
import { withRoute } from "@/lib/http/route";
import { assertCan } from "@/lib/policy";

/** Data export (data-export-delete): everything we store about the signed-in user, nothing else. */
export const POST = withRoute({ access: "customer", rateLimit: "strict", body: z.object({}).strict() }, async ({ actor, ip }) => {
  if (actor.kind !== "user") throw new Error("unreachable");
  assertCan(actor, "account:export", { type: "account", id: actor.id });
  const user = await db.user.findUniqueOrThrow({
    where: { id: actor.id },
    select: { id: true, name: true, email: true, emailVerified: true, createdAt: true, twoFactorEnabled: true },
  });
  const orders = await db.order.findMany({
    where: { userId: actor.id },
    select: { number: true, status: true, currency: true, totalMinor: true, createdAt: true, lines: { select: { nameSnapshot: true, quantity: true, unitPriceMinor: true } } },
  });
  const modules: Record<string, unknown> = {};
  for (const h of HOOKS) if (h.exportData) modules[h.module] = await h.exportData(db, actor.id);
  await audit({ actor, action: "account.exported", target: `user:${actor.id}`, ip });
  return new Response(JSON.stringify({ exportedAt: new Date().toISOString(), user, orders, ...modules }, null, 2), {
    headers: { "content-type": "application/json", "content-disposition": 'attachment; filename="my-data.json"', "cache-control": "no-store" },
  });
});
