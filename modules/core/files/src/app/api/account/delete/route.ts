import { z } from "zod";
import { audit } from "@/lib/audit";
import { HOOKS } from "@/generated/hooks";
import { db } from "@/lib/db";
import { withRoute } from "@/lib/http/route";
import { assertCan } from "@/lib/policy";

/**
 * Account deletion (data-export-delete). Personal data is erased; orders are kept for accounting
 * but no longer linked to a person. Sessions, credentials and 2FA secrets are deleted.
 */
const Body = z.object({ confirm: z.literal("DELETE MY ACCOUNT") }).strict();

export const POST = withRoute({ access: "customer", rateLimit: "strict", body: Body }, async ({ actor, ip }) => {
  if (actor.kind !== "user") throw new Error("unreachable");
  assertCan(actor, "account:delete", { type: "account", id: actor.id });
  await db.$transaction(async (tx) => {
    for (const h of HOOKS) await h.onAccountDeleted?.(tx, actor.id);
    await tx.order.updateMany({ where: { userId: actor.id }, data: { userId: null } });
    await tx.cart.deleteMany({ where: { userId: actor.id } });
    await tx.user.delete({ where: { id: actor.id } });
    await audit({ actor, action: "account.deleted", target: `user:${actor.id}`, ip }, tx);
  });
  return { deleted: true };
});
