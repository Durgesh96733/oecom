import "server-only";
import { z } from "zod";
import type { StepHandler } from "@/lib/checkout/types";
import { db } from "@/lib/db";
import { badRequest, unauthorized } from "@/lib/http/errors";
import { assertCan } from "@/lib/policy";
import { AddressInput, MAX_ADDRESSES } from "@/modules/physical-goods/address";

/** Either a saved address of the signed-in customer, or a new one (optionally saved). */
const Input = z.union([
  z.object({ addressId: z.string().min(1).max(64) }).strict(),
  z.object({ address: AddressInput, save: z.boolean() }).strict(),
]);

export const handler: StepHandler = {
  schema: Input,
  async handle(ctx, raw) {
    if (ctx.actor.kind !== "user") throw unauthorized();
    const input = raw as z.output<typeof Input>;
    if ("addressId" in input) {
      const a = await db.address.findUnique({ where: { id: input.addressId } });
      // Foreign or missing ids get the same answer (404 from assertCan / not found here).
      if (!a) throw badRequest("That address was not found.", "address_not_found");
      assertCan(ctx.actor, "address:use", { type: "module", kind: "address", ownerId: a.userId });
      const { id, userId: _u, createdAt: _c, ...snapshot } = a;
      return { addressId: id, country: a.country, snapshot: Object.fromEntries(Object.entries(snapshot).filter(([, v]) => v !== null)) };
    }
    let addressId: string | null = null;
    if (input.save) {
      if ((await db.address.count({ where: { userId: ctx.actor.id } })) >= MAX_ADDRESSES) throw badRequest("You have saved the maximum number of addresses.", "too_many_addresses");
      addressId = (await db.address.create({ data: { ...input.address, userId: ctx.actor.id } })).id;
    }
    return { addressId, country: input.address.country, snapshot: input.address };
  },
};
