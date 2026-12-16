import { z } from "zod";
import { db } from "@/lib/db";
import { notFound } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { assertCan } from "@/lib/policy";
import { AddressInput } from "@/modules/physical-goods/address";
import type { Actor } from "@/lib/session";

const Params = z.object({ id: z.string().min(1).max(64) }).strict();
const PUBLIC_FIELDS = { id: true, fullName: true, line1: true, line2: true, city: true, region: true, postalCode: true, country: true, phone: true } as const;

/** Loads an address and checks ownership. Missing and foreign ids both answer 404 (object-level-authz). */
async function owned(actor: Actor, id: string, verb: "read" | "update" | "delete") {
  const a = await db.address.findUnique({ where: { id } });
  if (!a) throw notFound();
  assertCan(actor, `address:${verb}`, { type: "module", kind: "address", ownerId: a.userId });
  return a;
}

export const GET = withRoute({ access: "customer", rateLimit: "standard", params: Params }, async ({ actor, params }) => {
  await owned(actor, params.id, "read");
  return { address: await db.address.findUniqueOrThrow({ where: { id: params.id }, select: PUBLIC_FIELDS }) };
});

export const PATCH = withRoute({ access: "customer", rateLimit: "strict", params: Params, body: AddressInput }, async ({ actor, params, body }) => {
  await owned(actor, params.id, "update");
  return { address: await db.address.update({ where: { id: params.id }, data: body, select: PUBLIC_FIELDS }) };
});

export const DELETE = withRoute({ access: "customer", rateLimit: "strict", params: Params }, async ({ actor, params }) => {
  await owned(actor, params.id, "delete");
  await db.address.delete({ where: { id: params.id } });
  return { deleted: true };
});
