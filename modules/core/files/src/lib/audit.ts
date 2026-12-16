import "server-only";
import { createHash } from "node:crypto";
import type { Actor } from "./session";
import { db, type Tx } from "./db";
import { redact } from "./log";

/**
 * Append-only security audit log (audit-log). Written in the same transaction as the change it
 * records whenever a transaction client is passed. There is no update or delete path in the app.
 */
export type AuditAction =
  | "auth.sign_in"
  | "auth.sign_up"
  | "order.created"
  | "order.status_changed"
  | "order.transition_rejected"
  | "payment.rejected"
  | "payment.refund_needed"
  | "account.exported"
  | "account.deleted"
  | "admin.access_denied"
  | "authz.denied"
  // Module actions are namespaced: "module.<module-id>.<action>".
  | `module.${string}.${string}`;

export async function audit(
  entry: { actor: Actor | null; action: AuditAction; target: string; detail?: Record<string, unknown>; ip?: string },
  tx?: Tx,
): Promise<void> {
  const client = tx ?? db;
  await client.auditLog.create({
    data: {
      actorId: entry.actor?.kind === "user" ? entry.actor.id : null,
      actorRole: entry.actor?.kind === "user" ? entry.actor.role : "anonymous",
      action: entry.action,
      target: entry.target.slice(0, 200),
      detail: JSON.stringify(redact(entry.detail ?? {})).slice(0, 4000),
      ipHash: entry.ip && entry.ip !== "unknown" ? createHash("sha256").update(entry.ip).digest("base64url").slice(0, 22) : null,
    },
  });
}
