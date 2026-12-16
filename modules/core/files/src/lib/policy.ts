import { HOOKS } from "@/generated/hooks";
import type { ModuleResource } from "./hooks";
import type { Actor } from "./session";
import { forbidden, notFound, unauthorized } from "./http/errors";

/**
 * Central authorization (central-policy-deny-default, object-level-authz).
 *
 * Every protected read or write calls authorize()/assertCan() with the actor, an action and the
 * concrete resource (including its owner). Unknown actions and resources are DENIED. Modules add
 * rules to POLICY_RULES; they never write ad-hoc checks in route handlers.
 */
export type Resource =
  | { type: "product" }
  | { type: "cart"; ownerId: string | null; holdsCartToken: boolean }
  | { type: "checkout"; ownerId: string | null; holdsCartToken: boolean }
  | { type: "order"; ownerId: string | null }
  | { type: "account"; id: string }
  | { type: "admin" }
  | ModuleResource;

export type CoreAction =
  | "product:read"
  | "cart:read"
  | "cart:write"
  | "checkout:submit"
  | "order:read"
  | "order:pay-simulated"
  | "account:export"
  | "account:delete"
  | "admin:access";

/** Module actions are "<kind>:<verb>", e.g. "address:update"; their rules come from module hooks. */
export type Action = CoreAction | `${string}:${string}`;

type Rule = (actor: Actor, resource: Resource) => boolean;

const isUser = (a: Actor): a is Extract<Actor, { kind: "user" }> => a.kind === "user";
const isAdmin = (a: Actor) => isUser(a) && a.role === "admin" && a.mfa;
const owns = (a: Actor, ownerId: string | null) => isUser(a) && ownerId !== null && a.id === ownerId;

export const POLICY_RULES: Readonly<Record<CoreAction, Rule>> = {
  "product:read": (_a, r) => r.type === "product",
  // Carts are reachable by their bearer cookie token, or by their signed-in owner.
  "cart:read": (a, r) => r.type === "cart" && (r.holdsCartToken || owns(a, r.ownerId)),
  "cart:write": (a, r) => r.type === "cart" && (r.holdsCartToken || owns(a, r.ownerId)),
  "checkout:submit": (a, r) => r.type === "checkout" && r.holdsCartToken && (r.ownerId === null || owns(a, r.ownerId)),
  "order:read": (a, r) => r.type === "order" && (owns(a, r.ownerId) || isAdmin(a)),
  "order:pay-simulated": (a, r) => r.type === "order" && owns(a, r.ownerId),
  "account:export": (a, r) => r.type === "account" && isUser(a) && a.id === r.id,
  "account:delete": (a, r) => r.type === "account" && isUser(a) && a.id === r.id,
  // Admin needs the role AND two-factor authentication (admin-mfa-required).
  "admin:access": (a, r) => r.type === "admin" && isAdmin(a),
};

const MODULE_RULES: ReadonlyMap<string, (a: Actor, r: ModuleResource) => boolean> = new Map(
  HOOKS.flatMap((h) => Object.entries(h.policies ?? {})),
);

export function authorize(actor: Actor, action: Action, resource: Resource): boolean {
  try {
    if (Object.prototype.hasOwnProperty.call(POLICY_RULES, action)) return POLICY_RULES[action as CoreAction](actor, resource) === true;
    const rule = MODULE_RULES.get(action);
    // Module rules only ever see module resources whose kind matches the action prefix.
    if (!rule || resource.type !== "module" || !action.startsWith(`${resource.kind}:`)) return false;
    return rule(actor, resource) === true;
  } catch {
    return false;
  }
}

/**
 * Throws instead of returning false. Object reads answer 404 (not 403) so callers cannot tell
 * whether someone else's object exists.
 */
export function assertCan(actor: Actor, action: Action, resource: Resource): void {
  if (authorize(actor, action, resource)) return;
  if (actor.kind === "anonymous" && resource.type !== "cart" && resource.type !== "checkout" && resource.type !== "product") throw unauthorized();
  if (resource.type === "order" || resource.type === "account" || (resource.type === "module" && resource.ownerId !== null)) throw notFound();
  throw forbidden();
}
