import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { conflict, notFound } from "@/lib/http/errors";
import { paymentProvider } from "@/lib/payments/provider";
import { assertCan } from "@/lib/policy";
import type { Actor } from "@/lib/session";

export const IdParams = z.object({ id: z.string().min(1).max(64) }).strict();
export const EmptyBody = z.object({}).strict();

/** Loads a subscription and applies the owner policy for `verb` (404 for anyone else). */
export async function loadOwned(actor: Actor, id: string, verb: "cancel" | "resume" | "update-payment") {
  const sub = await db.subscription.findUnique({ where: { id } });
  if (!sub) throw notFound();
  assertCan(actor, `subscription:${verb}`, { type: "module", kind: "subscription", ownerId: sub.userId });
  return sub;
}

export const LIVE = ["trialing", "active", "past_due"] as const;
export const isLive = (status: string) => (LIVE as readonly string[]).includes(status);

export async function setCancel(actor: Actor, id: string, cancel: boolean, ip: string) {
  const sub = await loadOwned(actor, id, cancel ? "cancel" : "resume");
  if (!isLive(sub.status)) throw conflict("This subscription has ended.", "subscription_ended");
  if (sub.cancelAtPeriodEnd === cancel) return sub;
  // The provider is the source of truth: change it first, then mirror (its webhook confirms later).
  const provider = paymentProvider();
  if (provider.name !== sub.provider) throw conflict("This subscription is managed by another payment provider.", "provider_mismatch");
  await provider.setCancelAtPeriodEnd(sub.providerSubscriptionId, cancel);
  return db.$transaction(async (tx) => {
    const updated = await tx.subscription.update({ where: { id: sub.id }, data: { cancelAtPeriodEnd: cancel } });
    await audit({ actor, action: cancel ? "module.subscriptions.cancel_requested" : "module.subscriptions.resumed", target: `subscription:${sub.id}`, ip }, tx);
    return updated;
  });
}
