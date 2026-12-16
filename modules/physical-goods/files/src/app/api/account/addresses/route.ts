import { db } from "@/lib/db";
import { badRequest } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { AddressInput, MAX_ADDRESSES } from "@/modules/physical-goods/address";

const PUBLIC_FIELDS = { id: true, fullName: true, line1: true, line2: true, city: true, region: true, postalCode: true, country: true, phone: true } as const;

/** The caller's own addresses only: the query is scoped by the session user, never by input. */
export const GET = withRoute({ access: "customer", rateLimit: "standard" }, async ({ actor }) => {
  if (actor.kind !== "user") throw new Error("unreachable");
  return { addresses: await db.address.findMany({ where: { userId: actor.id }, select: PUBLIC_FIELDS, orderBy: { createdAt: "desc" } }) };
});

export const POST = withRoute({ access: "customer", rateLimit: "strict", body: AddressInput }, async ({ actor, body }) => {
  if (actor.kind !== "user") throw new Error("unreachable");
  if ((await db.address.count({ where: { userId: actor.id } })) >= MAX_ADDRESSES) throw badRequest("You have saved the maximum number of addresses.", "too_many_addresses");
  return { address: await db.address.create({ data: { ...body, userId: actor.id }, select: PUBLIC_FIELDS }) };
});

