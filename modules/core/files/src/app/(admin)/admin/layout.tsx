import { headers } from "next/headers";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { SLOTS } from "@/generated/slots";
import { audit } from "@/lib/audit";
import { authorize } from "@/lib/policy";
import { getActor } from "@/lib/session";

/**
 * Admin route group guard (admin-route-isolation, admin-mfa-required). Requires role=admin AND
 * two-factor authentication. Everyone else gets a 404, and the attempt is audited.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const actor = await getActor(await headers());
  if (!authorize(actor, "admin:access", { type: "admin" })) {
    if (actor.kind === "user") await audit({ actor, action: "admin.access_denied", target: "admin" });
    notFound();
  }
  const Nav = SLOTS["admin.nav"];
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between"><h1 className="font-display text-3xl">Admin</h1><Nav /></div>
      {children}
    </div>
  );
}
